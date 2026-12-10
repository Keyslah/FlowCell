// SPDX-License-Identifier: GPL-3.0-or-later
// FlowCell smoothing presets for the matching patched Krita build. The bridge
// saves settings outside artwork and applies them to the active brush tool;
// it refuses ambiguous windows, busy images and invalid persisted data.
#include <KisActionPlugin.h>
#include <KisDocument.h>
#include <KisMainWindow.h>
#include <KisPart.h>
#include <KisView.h>
#include <KoCanvasController.h>
#include <KoToolBase.h>
#include <KoToolManager.h>
#include <kis_canvas2.h>
#include <kis_image.h>
#include <kpluginfactory.h>

#include <QApplication>
#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QLockFile>
#include <QPointer>
#include <QRegularExpression>
#include <QSaveFile>
#include <QSet>
#include <QTimer>
#include <QUuid>

class FlowCellSmoothingBridge : public QObject
{
public:
    explicit FlowCellSmoothingBridge(QObject *parent) : QObject(parent)
    {
        const QString local = qEnvironmentVariable("LOCALAPPDATA");
        if (local.isEmpty()) return;
        m_dir = QDir(local).filePath(QStringLiteral("FlowCell/KritaSmoothing"));
        if (!QDir().mkpath(m_dir)) return;
        m_library = QDir(m_dir).filePath(QStringLiteral("presets.json"));
        m_pid = QString::number(QCoreApplication::applicationPid());
        m_session = QUuid::createUuid().toString(QUuid::WithoutBraces);
        if (!writeJson(QDir(m_dir).filePath(QStringLiteral("ready-%1.json").arg(m_pid)),
                       {{"version", 1}, {"pid", double(QCoreApplication::applicationPid())}, {"session", m_session}})) return;
        auto *timer = new QTimer(this);
        connect(timer, &QTimer::timeout, this, [this] { poll(); });
        timer->start(100);
    }

private:
    static bool writeJson(const QString &path, const QJsonObject &value)
    {
        QSaveFile file(path);
        if (!file.open(QIODevice::WriteOnly)) return false;
        const QByteArray bytes = QJsonDocument(value).toJson(QJsonDocument::Compact);
        return file.write(bytes) == bytes.size() && file.commit();
    }

    static QString modeName(int mode)
    {
        switch (mode) {
        case 0: return QStringLiteral("Off");
        case 1: return QStringLiteral("Basic");
        case 2: return QStringLiteral("Weighted");
        case 3: return QStringLiteral("Stabilizer");
        case 4: return QStringLiteral("Pixel");
        default: return {};
        }
    }

    static bool validState(const QJsonObject &state)
    {
        if (state.value("version").toInt(-1) != 2 || modeName(state.value("mode").toInt(-1)).isEmpty()) return false;
        for (const char *key : {"distanceMin", "distanceMax", "strokeEnding", "delayDistance"})
            if (!state.value(QLatin1String(key)).isDouble()) return false;
        for (const char *key : {"distanceLocked", "smoothPressure", "scalableDistance", "delay", "finishLine", "stabilizeSensors"})
            if (!state.value(QLatin1String(key)).isBool()) return false;
        return true;
    }

    bool readLibrary(QJsonObject *library, QString *error) const
    {
        QFile file(m_library);
        if (!file.exists()) { *library = {{"version", 1}, {"fallback", 0}, {"presets", QJsonArray()}}; return true; }
        if (!file.open(QIODevice::ReadOnly)) { *error = QStringLiteral("Saved smoothing presets could not be read; they were left unchanged."); return false; }
        QJsonParseError parse;
        const QJsonDocument json = QJsonDocument::fromJson(file.readAll(), &parse);
        if (parse.error != QJsonParseError::NoError || !json.isObject()) {
            *error = QStringLiteral("Saved smoothing presets are invalid; they were left unchanged."); return false;
        }
        *library = json.object();
        const int fallback = library->value("fallback").toInt(-1);
        if (library->value("version").toInt(-1) != 1 || (fallback != 0 && fallback != 1) || !library->value("presets").isArray()) {
            *error = QStringLiteral("Saved smoothing presets have an unsupported format; they were left unchanged."); return false;
        }
        QSet<QString> ids;
        const QRegularExpression validId(QStringLiteral("^[0-9a-f-]{36}$"));
        for (const QJsonValue &value : library->value("presets").toArray()) {
            const QJsonObject entry = value.toObject();
            const QString id = entry.value("id").toString();
            const QJsonObject state = entry.value("state").toObject();
            const int alternate = entry.value("fallback").toInt(-1);
            if (!value.isObject() || !validId.match(id).hasMatch() || ids.contains(id)
                || entry.value("label").toString().isEmpty() || !validState(state)
                || (alternate != 0 && alternate != 1) || alternate == state.value("mode").toInt(-1)) {
                *error = QStringLiteral("Saved smoothing presets are invalid; they were left unchanged."); return false;
            }
            ids.insert(id);
        }
        return true;
    }

    static KoToolBase *brush(QString *error)
    {
        const auto windows = KisPart::instance()->mainWindows();
        if (windows.size() != 1) { *error = QStringLiteral("Use one Krita window when changing smoothing."); return nullptr; }
        KisMainWindow *window = KisPart::instance()->currentMainwindow();
        KisView *view = window ? window->activeView() : nullptr;
        KisDocument *doc = view ? view->document() : nullptr;
        KisCanvas2 *canvas = view ? view->canvasBase() : nullptr;
        if (!doc || !doc->image() || !canvas) { *error = QStringLiteral("Open a drawing in Krita first."); return nullptr; }
        if (QApplication::activeModalWidget()) { *error = QStringLiteral("Close the Krita dialog first."); return nullptr; }
        if (!doc->image()->isIdle()) { *error = QStringLiteral("Krita is still processing; try again."); return nullptr; }
        KoToolManager *manager = KoToolManager::instance();
        KoCanvasController *active = manager->activeCanvasController();
        if (!active || active->canvas() != canvas) { *error = QStringLiteral("Select the drawing canvas in Krita first."); return nullptr; }
        KoToolBase *tool = manager->toolById(canvas, manager->activeToolId());
        if (!tool || !tool->inherits("KisToolBrush")) tool = manager->toolById(canvas, QStringLiteral("KritaShape/KisToolBrush"));
        if (!tool || tool->canvas() != canvas) { *error = QStringLiteral("The Freehand Brush is unavailable for this canvas."); return nullptr; }
        return tool;
    }

    static bool readState(KoToolBase *tool, QJsonObject *state, QString *error)
    {
        if (!tool || !QMetaObject::invokeMethod(tool, "brushSmoothingState", Qt::DirectConnection,
                                                 Q_RETURN_ARG(QJsonObject, *state)) || !validState(*state)) {
            if (error->isEmpty()) *error = QStringLiteral("This Krita build cannot read brush smoothing settings.");
            return false;
        }
        return true;
    }

    QJsonObject handle(const QJsonObject &request, QString *error)
    {
        const QString action = request.value("action").toString();
        if (action == QLatin1String("inspect")) {
            QJsonObject state;
            return readState(brush(error), &state, error) ? QJsonObject{{"state", state}} : QJsonObject();
        }
        const bool writing = action == QLatin1String("capture") || action == QLatin1String("remove") || action == QLatin1String("fallback");
        QLockFile lock(m_library + QStringLiteral(".lock"));
        lock.setStaleLockTime(0);
        if (writing && !lock.tryLock(0)) { *error = QStringLiteral("Smoothing presets are being changed elsewhere; try again."); return {}; }
        QJsonObject library;
        if (!readLibrary(&library, error)) return {};
        QJsonArray entries = library.value("presets").toArray();
        if (action == QLatin1String("list")) return library;
        if (action == QLatin1String("fallback")) {
            const int next = request.value("value").toInt(-1);
            if (next != 0 && next != 1) { *error = QStringLiteral("Invalid alternate smoothing mode."); return {}; }
            library.insert("fallback", next);
        } else if (action == QLatin1String("capture")) {
            QJsonObject state;
            if (!readState(brush(error), &state, error)) return {};
            const int mode = state.value("mode").toInt(-1);
            int alternate = library.value("fallback").toInt();
            if (alternate == mode) alternate = mode == 0 ? 1 : 0;
            QSet<QString> names;
            for (const QJsonValue &entry : entries) names.insert(entry.toObject().value("label").toString());
            int number = 1;
            QString label;
            do { label = QStringLiteral("%1 %2").arg(modeName(mode)).arg(number++); } while (names.contains(label));
            entries.append(QJsonObject{{"id", QUuid::createUuid().toString(QUuid::WithoutBraces)}, {"label", label},
                                       {"fallback", alternate}, {"state", state}});
            library.insert("presets", entries);
        } else if (action == QLatin1String("remove") || action == QLatin1String("apply") || action == QLatin1String("details")) {
            const QString id = request.value("id").toString();
            int index = -1;
            for (int i = 0; i < entries.size(); ++i) if (entries.at(i).toObject().value("id").toString() == id) { index = i; break; }
            if (index < 0) { *error = QStringLiteral("This smoothing preset is no longer available."); return {}; }
            const QJsonObject entry = entries.at(index).toObject();
            if (action == QLatin1String("details")) return {{"state", entry.value("state")}, {"fallback", entry.value("fallback")}};
            if (action == QLatin1String("remove")) { entries.removeAt(index); library.insert("presets", entries); }
            else {
                KoToolBase *tool = brush(error);
                QJsonObject live;
                if (!readState(tool, &live, error)) return {};
                const QJsonObject saved = entry.value("state").toObject();
                const QJsonObject next = live == saved ? QJsonObject{{"mode", entry.value("fallback")}} : saved;
                bool applied = false;
                if (!QMetaObject::invokeMethod(tool, "applyBrushSmoothingState", Qt::DirectConnection,
                                               Q_RETURN_ARG(bool, applied), Q_ARG(QJsonObject, next)) || !applied
                    || !readState(tool, &live, error)) {
                    if (error->isEmpty()) *error = QStringLiteral("Krita could not apply the smoothing preset.");
                    return {};
                }
                for (auto it = next.constBegin(); it != next.constEnd(); ++it) {
                    if (live.value(it.key()) != it.value()) { *error = QStringLiteral("Krita did not restore every smoothing setting."); return {}; }
                }
                return {{"mode", live.value("mode")}};
            }
        } else { *error = QStringLiteral("Unsupported smoothing request."); return {}; }
        if (!writeJson(m_library, library)) { *error = QStringLiteral("Smoothing presets could not be saved."); return {}; }
        return library;
    }

    void poll()
    {
        if (m_busy) return;
        const QRegularExpression valid(QStringLiteral("^%1-[0-9a-f]{32}\\.request\\.json$").arg(m_pid));
        const QStringList names = QDir(m_dir).entryList({m_pid + QStringLiteral("-*.request.json")}, QDir::Files, QDir::Name);
        for (const QString &name : names) {
            if (!valid.match(name).hasMatch()) continue;
            m_busy = true;
            const QString path = QDir(m_dir).filePath(name);
            QFile file(path);
            QString error;
            QJsonObject result;
            if (!file.open(QIODevice::ReadOnly) || file.size() > 8192) error = QStringLiteral("Invalid smoothing request.");
            else {
                const QJsonDocument json = QJsonDocument::fromJson(file.readAll());
                const QJsonObject request = json.object();
                if (!json.isObject() || request.value("session").toString() != m_session ||
                    request.value("expires").toDouble() < QDateTime::currentSecsSinceEpoch())
                    error = QStringLiteral("Expired or invalid smoothing request.");
                else result = handle(request, &error);
            }
            file.close();
            QFile::remove(path); // Short-lived bridge request, never user content.
            const QString responseName = name.left(name.size() - QStringLiteral(".request.json").size()) + QStringLiteral(".response.json");
            writeJson(QDir(m_dir).filePath(responseName), error.isEmpty() ? QJsonObject{{"ok", true}, {"result", result}}
                                                                          : QJsonObject{{"ok", false}, {"error", error}});
            m_busy = false;
            break;
        }
    }

    QString m_dir, m_library, m_pid, m_session;
    bool m_busy = false;
};

class FlowCellSmoothing : public KisActionPlugin
{
    Q_OBJECT
public:
    FlowCellSmoothing(QObject *parent, const QVariantList &) : KisActionPlugin(parent)
    {
        static QPointer<FlowCellSmoothingBridge> bridge;
        if (!bridge) bridge = new FlowCellSmoothingBridge(qApp);
    }
};

K_PLUGIN_FACTORY_WITH_JSON(FlowCellSmoothingFactory, "kritaflowcellsmoothing.json", registerPlugin<FlowCellSmoothing>();)
#include "flowcell_smoothing.moc"
