// SPDX-License-Identifier: GPL-3.0-or-later
// FlowCell brush-size bridge. Preview clones the active preset and draws its
// outline without changing it; commit changes only the current brush size.
// Requests are process-scoped and expire. Ambiguous windows and busy images
// are refused; the click-through preview is temporary and never paints artwork.
#include <KisActionPlugin.h>
#include <KisDocument.h>
#include <KisMainWindow.h>
#include <KisPart.h>
#include <KisView.h>
#include <KisViewManager.h>
#include <kis_canvas2.h>
#include <kis_canvas_resource_provider.h>
#include <kis_coordinates_converter.h>
#include <kis_image.h>
#include <kis_image_config.h>
#include <brushengine/kis_paintop.h>
#include <brushengine/kis_paint_information.h>
#include <brushengine/kis_paintop_preset.h>
#include <brushengine/kis_paintop_settings.h>
#include <brushengine/KisOptimizedBrushOutline.h>
#include <kpluginfactory.h>

#include <QApplication>
#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QJsonDocument>
#include <QJsonObject>
#include <QPainter>
#include <QPointer>
#include <QRegularExpression>
#include <QSaveFile>
#include <QTimer>
#include <QUuid>
#include <QWidget>
#include <cmath>

class FlowCellBrushSizePreview final : public QWidget
{
public:
    explicit FlowCellBrushSizePreview(QWidget *parent) : QWidget(parent)
    {
        setAttribute(Qt::WA_TransparentForMouseEvents);
        setAttribute(Qt::WA_TranslucentBackground);
        hide();
    }
    void setOutline(const KisOptimizedBrushOutline &outline) { m_outline = outline; show(); raise(); update(); }
protected:
    void paintEvent(QPaintEvent *) override
    {
        QPainter painter(this);
        painter.setRenderHint(QPainter::Antialiasing);
        painter.setBrush(Qt::NoBrush);
        painter.setPen(QPen(Qt::black, 3));
        for (const QPolygonF &line : m_outline) painter.drawPolyline(line);
        painter.setPen(QPen(Qt::white, 1));
        for (const QPolygonF &line : m_outline) painter.drawPolyline(line);
    }
private:
    KisOptimizedBrushOutline m_outline;
};

class FlowCellBrushSizeBridge : public QObject
{
public:
    explicit FlowCellBrushSizeBridge(QObject *parent) : QObject(parent)
    {
        const QString local = qEnvironmentVariable("LOCALAPPDATA");
        if (local.isEmpty()) return;
        m_dir = QDir(local).filePath(QStringLiteral("FlowCell/KritaBrushSize"));
        if (!QDir().mkpath(m_dir)) return;
        m_pid = QString::number(QCoreApplication::applicationPid());
        m_session = QUuid::createUuid().toString(QUuid::WithoutBraces);
        if (!writeJson(QDir(m_dir).filePath(QStringLiteral("ready-%1.json").arg(m_pid)),
                       {{"version", 1}, {"pid", double(QCoreApplication::applicationPid())}, {"session", m_session}})) return;
        m_clearTimer = new QTimer(this);
        m_clearTimer->setSingleShot(true);
        connect(m_clearTimer, &QTimer::timeout, this, [this] { clearPreview(); });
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
    void clearPreview()
    {
        if (m_clearTimer) m_clearTimer->stop();
        if (m_preview) m_preview->hide();
    }
    static KisView *view(QString *error)
    {
        if (KisPart::instance()->mainWindows().size() != 1) { *error = QStringLiteral("Use one Krita window to set brush size."); return nullptr; }
        KisMainWindow *window = KisPart::instance()->currentMainwindow();
        KisView *result = window ? window->activeView() : nullptr;
        KisDocument *doc = result ? result->document() : nullptr;
        if (!doc || !doc->image() || !result->canvasBase() || !result->viewManager()) {
            *error = QStringLiteral("Open a drawing in Krita first."); return nullptr;
        }
        if (QApplication::activeModalWidget()) { *error = QStringLiteral("Close the Krita dialog first."); return nullptr; }
        if (!doc->image()->isIdle()) { *error = QStringLiteral("Krita is still processing; try again."); return nullptr; }
        return result;
    }
    bool preview(KisView *target, double size, QString *error)
    {
        KisCanvas2 *canvas = target->canvasBase();
        QWidget *widget = canvas ? canvas->canvasWidget() : nullptr;
        auto *provider = target->viewManager()->canvasResourceProvider();
        if (!provider) { *error = QStringLiteral("The brush preview is unavailable for this drawing."); return false; }
        const auto preset = provider->currentPreset();
        if (!widget || !widget->isVisible() || !preset || !preset->settings()) {
            *error = QStringLiteral("The brush preview is unavailable for this drawing."); return false;
        }
        auto settings = preset->settings()->clone();
        if (!settings) { *error = QStringLiteral("Could not copy the current brush for preview."); return false; }
        settings->setPaintOpSize(size);
        if (!m_preview || m_preview->parentWidget() != widget) {
            clearPreview();
            delete m_preview.data();
            m_preview = new FlowCellBrushSizePreview(widget);
        }
        m_preview->setGeometry(widget->rect());
        const auto *converter = canvas->coordinatesConverter();
        const QPointF pixelPos = converter->widgetToImage(QPointF(m_preview->width() / 2.0, m_preview->height() / 2.0));
        KisPaintInformation info(pixelPos);
        info.setCanvasMirroredH(converter->xAxisMirrored());
        info.setCanvasMirroredV(converter->yAxisMirrored());
        info.setCanvasRotation(converter->rotationAngle());
        info.setRandomSource(new KisRandomSource());
        info.setPerStrokeRandomSource(new KisPerStrokeRandomSource());
        KisDistanceInformation distanceInfo(pixelPos, 0);
        auto registrar = info.registerDistanceInformation(&distanceInfo);
        KisPaintOpSettings::OutlineMode mode;
        mode.isVisible = true;
        mode.forceFullSize = true;
        auto outline = settings->brushOutline(info, mode, converter->effectivePhysicalZoom());
        outline.map(converter->imageToWidgetTransform());
        m_preview->setOutline(outline);
        m_clearTimer->start(1500);
        return true;
    }
    QJsonObject handle(const QJsonObject &request, QString *error)
    {
        const QString action = request.value("action").toString();
        if (action == QLatin1String("clear")) { clearPreview(); return {{"cleared", true}}; }
        if (action != QLatin1String("status") && action != QLatin1String("preview") && action != QLatin1String("commit")) {
            *error = QStringLiteral("Unsupported brush-size request."); return {};
        }
        KisView *target = view(error);
        if (!target) { clearPreview(); return {}; }
        auto *provider = target->viewManager()->canvasResourceProvider();
        if (!provider || !provider->currentPreset()) { *error = QStringLiteral("Select a brush in Krita first."); clearPreview(); return {}; }
        const double maximum = KisImageConfig(true).maxBrushSize();
        if (!std::isfinite(maximum) || maximum < 0.01) { *error = QStringLiteral("Krita's maximum brush size is invalid."); return {}; }
        if (action == QLatin1String("status")) return {{"size", provider->size()}, {"max", maximum}};
        const QJsonValue input = request.value("size");
        const double size = input.toDouble(-1);
        if (!input.isDouble() || !std::isfinite(size) || size < 0.01 || size > maximum) {
            *error = QStringLiteral("Invalid brush size."); clearPreview(); return {};
        }
        if (action == QLatin1String("preview")) {
            if (!preview(target, size, error)) { clearPreview(); return {}; }
            return {{"size", size}};
        }
        provider->setSize(size);
        clearPreview();
        return {{"size", provider->size()}};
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
            if (!file.open(QIODevice::ReadOnly) || file.size() > 8192) error = QStringLiteral("Invalid brush-size request.");
            else {
                const QJsonDocument json = QJsonDocument::fromJson(file.readAll());
                const QJsonObject request = json.object();
                if (!json.isObject() || request.value("session").toString() != m_session ||
                    request.value("expires").toDouble() < QDateTime::currentSecsSinceEpoch())
                    error = QStringLiteral("Expired or invalid brush-size request.");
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
    QString m_dir, m_pid, m_session;
    bool m_busy = false;
    QPointer<FlowCellBrushSizePreview> m_preview;
    QTimer *m_clearTimer = nullptr;
};

class FlowCellBrushSize : public KisActionPlugin
{
    Q_OBJECT
public:
    FlowCellBrushSize(QObject *parent, const QVariantList &) : KisActionPlugin(parent)
    {
        static QPointer<FlowCellBrushSizeBridge> bridge;
        if (!bridge) bridge = new FlowCellBrushSizeBridge(qApp);
    }
};

K_PLUGIN_FACTORY_WITH_JSON(FlowCellBrushSizeFactory, "kritaflowcellbrushsize.json", registerPlugin<FlowCellBrushSize>();)
#include "flowcell_brush_size.moc"
