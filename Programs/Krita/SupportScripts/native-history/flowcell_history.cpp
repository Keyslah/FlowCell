// SPDX-License-Identifier: GPL-3.0-or-later
// FlowCell history bridge for the matching native Krita build. It exposes only
// snapshot/select operations; selection changes the current document's undo
// position. Requests are process-scoped and expire. Active Transform tools and
// busy images are refused; unfinished Transform history is not supported.
#include <KisActionPlugin.h>
#include <KisDocument.h>
#include <KisMainWindow.h>
#include <KisPart.h>
#include <KisView.h>
#include <KoToolManager.h>
#include <kis_image.h>
#include <kundo2stack.h>
#include <kpluginfactory.h>

#include <QApplication>
#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QPointer>
#include <QRegularExpression>
#include <QSaveFile>
#include <QTimer>
#include <QUuid>
#include <QVector>

class FlowCellHistoryBridge : public QObject
{
public:
    explicit FlowCellHistoryBridge(QObject *parent) : QObject(parent)
    {
        const QString local = qEnvironmentVariable("LOCALAPPDATA");
        if (local.isEmpty()) return;
        m_dir = QDir(local).filePath(QStringLiteral("FlowCell/KritaHistory"));
        if (!QDir().mkpath(m_dir)) return;
        m_pid = QString::number(QCoreApplication::applicationPid());
        m_session = QUuid::createUuid().toString(QUuid::WithoutBraces);
        m_ready = QDir(m_dir).filePath(QStringLiteral("ready-%1.json").arg(m_pid));
        if (!writeJson(m_ready, {{"version", 1}, {"pid", double(QCoreApplication::applicationPid())},
                                {"session", m_session}})) return;
        auto *timer = new QTimer(this);
        connect(timer, &QTimer::timeout, this, [this] { poll(); });
        timer->start(100);
    }

private:
    static bool writeJson(const QString &path, const QJsonObject &object)
    {
        QSaveFile file(path);
        if (!file.open(QIODevice::WriteOnly)) return false;
        const QByteArray data = QJsonDocument(object).toJson(QJsonDocument::Compact);
        return file.write(data) == data.size() && file.commit();
    }

    static KisDocument *activeDocument()
    {
        KisMainWindow *window = KisPart::instance()->currentMainwindow();
        KisView *view = window ? window->activeView() : nullptr;
        return view ? view->document() : nullptr;
    }

    static QString unavailable(KisDocument *doc)
    {
        // currentMainwindow() falls back to the first window when FlowCell is
        // foreground. Refuse that ambiguous case instead of targeting it.
        if (KisPart::instance()->mainWindows().size() != 1)
            return QStringLiteral("Use one Krita window while selecting history.");
        if (!doc || !doc->image() || !doc->undoStack()) return QStringLiteral("Open a drawing in Krita first.");
        if (QApplication::activeModalWidget()) return QStringLiteral("Close the Krita dialog first.");
        if (KoToolManager::instance()->activeToolId() == QLatin1String("KisToolTransform"))
            return QStringLiteral("Finish the Transform and switch tools before using history.");
        if (!doc->image()->isIdle()) return QStringLiteral("Krita is still processing; try again.");
        return {};
    }

    void invalidate()
    {
        m_token.clear();
        for (const auto &connection : m_connections) QObject::disconnect(connection);
        m_connections.clear();
    }

    QJsonObject snapshot(QString *error)
    {
        invalidate();
        KisDocument *doc = activeDocument();
        *error = unavailable(doc);
        if (!error->isEmpty()) return {};
        KUndo2Stack *stack = doc->undoStack();
        m_doc = doc;
        m_image = doc->image().data();
        m_stack = stack;
        m_count = stack->count();
        m_index = stack->index();
        m_commands.clear();
        QJsonArray labels;
        labels.append(QStringLiteral("Initial state"));
        for (int i = 0; i < m_count; ++i) {
            m_commands.append(stack->command(i));
            labels.append(stack->text(i));
        }
        m_token = QUuid::createUuid().toString(QUuid::WithoutBraces);
        m_deadline = QDateTime::currentMSecsSinceEpoch() + 300000;
        const auto changed = [this] { invalidate(); };
        m_connections.append(connect(stack, &KUndo2Stack::indexChanged, this, changed));
        m_connections.append(connect(stack, &KUndo2Stack::canRedoChanged, this, changed));
        m_connections.append(connect(doc->image().data(), &KisImage::sigImageModified, this, changed));
        m_connections.append(connect(doc, &QObject::destroyed, this, changed));
        return {{"token", m_token}, {"index", m_index}, {"count", m_count}, {"labels", labels}};
    }

    QJsonObject select(const QJsonObject &request, QString *error)
    {
        KisDocument *doc = activeDocument();
        *error = unavailable(doc);
        if (!error->isEmpty()) { invalidate(); return {}; }
        if (m_token.isEmpty() || request.value("token").toString() != m_token ||
            QDateTime::currentMSecsSinceEpoch() > m_deadline || doc != m_doc ||
            !m_image || doc->image().data() != m_image ||
            !m_stack || doc->undoStack() != m_stack || m_stack->count() != m_count ||
            m_stack->index() != m_index) {
            *error = QStringLiteral("History changed; open the slider again.");
            invalidate();
            return {};
        }
        for (int i = 0; i < m_count; ++i) {
            if (m_stack->command(i) != m_commands.at(i)) {
                *error = QStringLiteral("History changed; open the slider again.");
                invalidate();
                return {};
            }
        }
        const QJsonValue value = request.value("index");
        const int index = value.toInt(-1);
        if (!value.isDouble() || value.toDouble() != index || index < 0 || index > m_count) {
            *error = QStringLiteral("Invalid history position.");
            invalidate();
            return {};
        }
        QPointer<KUndo2Stack> stack = m_stack;
        invalidate();
        stack->setIndex(index);
        if (!stack || stack->index() != index) {
            *error = QStringLiteral("Krita could not select that history position; try again.");
            return {};
        }
        return {{"index", index}};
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
            if (!file.open(QIODevice::ReadOnly) || file.size() > 8192) {
                error = QStringLiteral("Invalid history request.");
            } else {
                const QJsonDocument json = QJsonDocument::fromJson(file.readAll());
                const QJsonObject request = json.object();
                if (!json.isObject() || request.value("session").toString() != m_session ||
                    request.value("expires").toDouble() < QDateTime::currentSecsSinceEpoch()) {
                    error = QStringLiteral("Expired or invalid history request.");
                } else if (request.value("action").toString() == QLatin1String("snapshot")) {
                    result = snapshot(&error);
                } else if (request.value("action").toString() == QLatin1String("select")) {
                    result = select(request, &error);
                } else {
                    error = QStringLiteral("Unsupported history request.");
                }
            }
            file.close();
            // The request is a short-lived bridge message, not user content.
            QFile::remove(path);
            const QString responseName = name.left(name.size() - QStringLiteral(".request.json").size())
                    + QStringLiteral(".response.json");
            writeJson(QDir(m_dir).filePath(responseName), error.isEmpty()
                      ? QJsonObject{{"ok", true}, {"result", result}}
                      : QJsonObject{{"ok", false}, {"error", error}});
            m_busy = false;
            break;
        }
    }

    QString m_dir, m_pid, m_session, m_ready, m_token;
    qint64 m_deadline = 0;
    int m_count = 0, m_index = 0;
    bool m_busy = false;
    QPointer<KisDocument> m_doc;
    QPointer<KisImage> m_image;
    QPointer<KUndo2Stack> m_stack;
    QVector<const KUndo2Command *> m_commands;
    QList<QMetaObject::Connection> m_connections;
};

class FlowCellHistory : public KisActionPlugin
{
    Q_OBJECT
public:
    FlowCellHistory(QObject *parent, const QVariantList &) : KisActionPlugin(parent)
    {
        static QPointer<FlowCellHistoryBridge> bridge;
        if (!bridge) bridge = new FlowCellHistoryBridge(qApp);
    }
};

K_PLUGIN_FACTORY_WITH_JSON(FlowCellHistoryFactory, "kritaflowcellhistory.json", registerPlugin<FlowCellHistory>();)
#include "flowcell_history.moc"
