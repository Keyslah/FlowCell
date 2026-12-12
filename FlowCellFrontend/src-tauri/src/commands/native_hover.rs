//! Event-driven hover for transparent Button windows (Pop-outs, Fans and
//! grouped program windows).
//!
//! Each page publishes its exact hit shapes whenever its layout changes: every
//! Button core (or its `[data-hit-shape]`), tool field, resize handle and close
//! control, as rects, rounded rects or polygons with holes. A low-level mouse
//! hook queues every cursor move and button press; the native input worker
//! tests the whole queued path against each window's shapes in that window's
//! own client pixels, switches native click-through directly, and emits the
//! ordered enter/leave transitions to the page. Hover therefore no longer
//! depends on page frame timing or refresh rate, and a fast swipe across a
//! small Button still enters and leaves it.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub(crate) const NATIVE_BUTTON_HOVER_EVENT: &str = "flowcell-native-button-hover";

/// Path sampling step in physical pixels between two queued cursor points.
const SEGMENT_SAMPLE_STEP_PX: f64 = 1.0;
const MAX_SEGMENT_SAMPLES: usize = 1024;
const MAX_SHAPES_PER_WINDOW: usize = 1024;
const MAX_POINTS_PER_SHAPE: usize = 16_384;

pub(crate) const BUTTON_LEFT: u8 = 1;
pub(crate) const BUTTON_RIGHT: u8 = 2;
pub(crate) const BUTTON_MIDDLE: u8 = 4;
pub(crate) const BUTTON_X: u8 = 8;

// ---------------------------------------------------------------------------
// Published shapes (page -> Rust), in CSS pixels of the window's viewport.
// ---------------------------------------------------------------------------

#[derive(Deserialize, Clone, Copy, Debug, PartialEq)]
pub(crate) struct HoverRectInput {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
}

#[derive(Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum HoverGeometryInput {
    /// A box with optional elliptical corner radii, in the order top-left x/y,
    /// top-right x/y, bottom-right x/y, bottom-left x/y (CSS border-radius).
    #[serde(rename_all = "camelCase")]
    Rect {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        #[serde(default)]
        radii: Option<[f64; 8]>,
    },
    /// Outer and inner outlines of one filled area; the fill rule decides
    /// which inner outlines are holes.
    #[serde(rename_all = "camelCase")]
    Polygon {
        contours: Vec<Vec<[f64; 2]>>,
        #[serde(default)]
        even_odd: bool,
    },
}

#[derive(Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HoverShapeInput {
    pub(crate) key: String,
    /// A Button core: entering it emits a hover transition. Other shapes
    /// (fields, resize handles, close control) only make the window accept input.
    #[serde(default)]
    pub(crate) button: bool,
    /// Shapes allowed outside the window's clip rectangle (the close control).
    #[serde(default)]
    pub(crate) ignore_clip: bool,
    pub(crate) geometry: HoverGeometryInput,
}

#[derive(Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ButtonHoverShapesInput {
    /// One id per page instance, so a reloaded page is never mistaken for a
    /// stale publish of the previous one.
    pub(crate) session: String,
    pub(crate) revision: u64,
    /// CSS-to-physical pixel ratio of the page when it measured the shapes.
    pub(crate) pixel_ratio: f64,
    #[serde(default = "default_true")]
    pub(crate) enabled: bool,
    /// A geometry transition is moving the window: keep the current hover and
    /// input state until the page publishes the settled layout.
    #[serde(default)]
    pub(crate) suspended: bool,
    #[serde(default)]
    pub(crate) clip: Option<HoverRectInput>,
    #[serde(default)]
    pub(crate) shapes: Vec<HoverShapeInput>,
}

fn default_true() -> bool {
    true
}

// ---------------------------------------------------------------------------
// Compiled shapes, in physical pixels relative to the window's client origin.
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Bounds {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}

impl Bounds {
    fn from_rect(x: f64, y: f64, width: f64, height: f64, scale: f64) -> Option<Self> {
        if ![x, y, width, height].iter().all(|value| value.is_finite()) || width <= 0.0 || height <= 0.0 {
            return None;
        }
        Some(Self {
            left: x * scale,
            top: y * scale,
            right: (x + width) * scale,
            bottom: (y + height) * scale,
        })
    }

    fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.left && x < self.right && y >= self.top && y < self.bottom
    }

    fn union(self, other: Self) -> Self {
        Self {
            left: self.left.min(other.left),
            top: self.top.min(other.top),
            right: self.right.max(other.right),
            bottom: self.bottom.max(other.bottom),
        }
    }

    fn intersects(&self, other: &Self) -> bool {
        self.left <= other.right && other.left <= self.right && self.top <= other.bottom && other.top <= self.bottom
    }

    fn to_screen(self, frame: HoverFrame) -> Self {
        Self {
            left: frame.x + self.left * frame.scale,
            top: frame.y + self.top * frame.scale,
            right: frame.x + self.right * frame.scale,
            bottom: frame.y + self.bottom * frame.scale,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
enum HitGeometry {
    Rect,
    RoundedRect { radii: [f64; 8] },
    Polygon { contours: Vec<Vec<(f64, f64)>>, even_odd: bool },
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct HitShape {
    key: String,
    button: bool,
    ignore_clip: bool,
    bounds: Bounds,
    geometry: HitGeometry,
}

impl HitShape {
    fn contains(&self, x: f64, y: f64) -> bool {
        if !self.bounds.contains(x, y) {
            return false;
        }
        match &self.geometry {
            HitGeometry::Rect => true,
            HitGeometry::RoundedRect { radii } => rounded_rect_contains(&self.bounds, radii, x, y),
            HitGeometry::Polygon { contours, even_odd } => polygon_contains(contours, *even_odd, x, y),
        }
    }
}

/// Applies the CSS rule for overlapping corner curves: when adjacent radii
/// exceed a side, every radius shrinks by the same factor.
fn normalize_corner_radii(width: f64, height: f64, radii: [f64; 8]) -> Option<[f64; 8]> {
    let mut radii = radii.map(|value| if value.is_finite() && value > 0.0 { value } else { 0.0 });
    if radii.iter().all(|value| *value == 0.0) {
        return None;
    }
    let mut factor: f64 = 1.0;
    for (side, sum) in [
        (width, radii[0] + radii[2]),
        (width, radii[6] + radii[4]),
        (height, radii[1] + radii[7]),
        (height, radii[3] + radii[5]),
    ] {
        if sum > side && sum > 0.0 {
            factor = factor.min(side / sum);
        }
    }
    if factor < 1.0 {
        for value in &mut radii {
            *value *= factor;
        }
    }
    Some(radii)
}

fn rounded_rect_contains(bounds: &Bounds, radii: &[f64; 8], x: f64, y: f64) -> bool {
    let corners = [
        (bounds.left + radii[0], bounds.top + radii[1], radii[0], radii[1]),
        (bounds.right - radii[2], bounds.top + radii[3], radii[2], radii[3]),
        (bounds.right - radii[4], bounds.bottom - radii[5], radii[4], radii[5]),
        (bounds.left + radii[6], bounds.bottom - radii[7], radii[6], radii[7]),
    ];
    for (index, (center_x, center_y, radius_x, radius_y)) in corners.into_iter().enumerate() {
        if radius_x <= 0.0 || radius_y <= 0.0 {
            continue;
        }
        let in_corner = match index {
            0 => x < center_x && y < center_y,
            1 => x > center_x && y < center_y,
            2 => x > center_x && y > center_y,
            _ => x < center_x && y > center_y,
        };
        if in_corner {
            let dx = (x - center_x) / radius_x;
            let dy = (y - center_y) / radius_y;
            return dx * dx + dy * dy <= 1.0;
        }
    }
    true
}

/// Point-in-polygon over every outline of one filled area: winding number for
/// nonzero, crossing parity for evenodd, so inner outlines become holes exactly
/// as the browser fills them.
fn polygon_contains(contours: &[Vec<(f64, f64)>], even_odd: bool, x: f64, y: f64) -> bool {
    let mut winding = 0i32;
    let mut crossings = 0u32;
    for contour in contours {
        let count = contour.len();
        if count < 3 {
            continue;
        }
        for index in 0..count {
            let (x0, y0) = contour[index];
            let (x1, y1) = contour[(index + 1) % count];
            if (y0 <= y) == (y1 <= y) {
                continue;
            }
            let crossing_x = x0 + (y - y0) / (y1 - y0) * (x1 - x0);
            if crossing_x > x {
                crossings += 1;
                winding += if y1 > y0 { 1 } else { -1 };
            }
        }
    }
    if even_odd {
        crossings % 2 == 1
    } else {
        winding != 0
    }
}

fn compile_shape(input: &HoverShapeInput, scale: f64) -> Option<HitShape> {
    let (bounds, geometry) = match &input.geometry {
        HoverGeometryInput::Rect { x, y, width, height, radii } => {
            let bounds = Bounds::from_rect(*x, *y, *width, *height, scale)?;
            let geometry = radii
                .map(|radii| radii.map(|value| value * scale))
                .and_then(|radii| normalize_corner_radii(bounds.right - bounds.left, bounds.bottom - bounds.top, radii))
                .map_or(HitGeometry::Rect, |radii| HitGeometry::RoundedRect { radii });
            (bounds, geometry)
        }
        HoverGeometryInput::Polygon { contours, even_odd } => {
            let mut budget = MAX_POINTS_PER_SHAPE;
            let mut bounds: Option<Bounds> = None;
            let mut compiled = Vec::new();
            for contour in contours {
                if contour.len() < 3 || contour.len() > budget {
                    continue;
                }
                if !contour.iter().all(|[x, y]| x.is_finite() && y.is_finite()) {
                    continue;
                }
                budget -= contour.len();
                let points = contour.iter().map(|[x, y]| (x * scale, y * scale)).collect::<Vec<_>>();
                for (x, y) in &points {
                    let point = Bounds { left: *x, top: *y, right: *x, bottom: *y };
                    bounds = Some(bounds.map_or(point, |bounds| bounds.union(point)));
                }
                compiled.push(points);
            }
            let bounds = bounds.filter(|bounds| bounds.right > bounds.left && bounds.bottom > bounds.top)?;
            (bounds, HitGeometry::Polygon { contours: compiled, even_odd: *even_odd })
        }
    };
    Some(HitShape {
        key: input.key.clone(),
        button: input.button,
        ignore_clip: input.ignore_clip,
        bounds,
        geometry,
    })
}

// ---------------------------------------------------------------------------
// Hover state machine.
// ---------------------------------------------------------------------------

/// Where one window's client area is on screen right now, in physical pixels,
/// and how its current DPI relates to the DPI its shapes were measured at.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct HoverFrame {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) scale: f64,
}

pub(crate) trait HoverEnvironment {
    /// The window's client frame, or `None` when it is hidden, minimized or gone.
    fn frame(&self, hwnd: isize, published_dpi: u32) -> Option<HoverFrame>;
    /// The highest of `hwnds` in Z order.
    fn topmost(&self, hwnds: &[isize]) -> isize;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum HoverInput {
    Move(i32, i32),
    ButtonDown(u8, i32, i32),
    ButtonUp(u8, i32, i32),
    /// Re-evaluate at the last cursor point (new shapes, scope or window frame).
    Refresh,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HoverTransition {
    pub(crate) key: String,
    pub(crate) entered: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NativeButtonHoverEvent {
    pub(crate) label: String,
    pub(crate) revision: u64,
    pub(crate) transitions: Vec<HoverTransition>,
    pub(crate) hovered: Option<String>,
    pub(crate) inside: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct HoverWindowUpdate {
    pub(crate) label: String,
    pub(crate) hwnd: isize,
    /// Whether the native window should accept mouse input right now.
    pub(crate) input: bool,
    /// The page event, when its hover changed.
    pub(crate) event: Option<NativeButtonHoverEvent>,
    pub(crate) retired: bool,
}

#[derive(Clone, Debug)]
struct HoverWindow {
    hwnd: isize,
    session: String,
    revision: u64,
    enabled: bool,
    suspended: bool,
    scope_active: bool,
    retired: bool,
    published_dpi: u32,
    clip: Option<Bounds>,
    shapes: Vec<HitShape>,
    bounds: Option<Bounds>,
    hovered: Option<String>,
    inside: bool,
    input: bool,
}

impl HoverWindow {
    fn new(hwnd: isize, scope_active: bool) -> Self {
        Self {
            hwnd,
            session: String::new(),
            revision: 0,
            enabled: false,
            suspended: false,
            scope_active,
            retired: false,
            published_dpi: 0,
            clip: None,
            shapes: Vec::new(),
            bounds: None,
            hovered: None,
            inside: false,
            input: false,
        }
    }

    /// `None` outside every shape; otherwise the topmost hit Button shape, if
    /// any (later shapes paint above earlier ones in document order).
    fn hit(&self, x: f64, y: f64) -> Option<Option<usize>> {
        if !self.bounds?.contains(x, y) {
            return None;
        }
        let in_clip = self.clip.map_or(true, |clip| clip.contains(x, y));
        let mut inside = false;
        let mut button = None;
        for (index, shape) in self.shapes.iter().enumerate() {
            if (!in_clip && !shape.ignore_clip) || !shape.contains(x, y) {
                continue;
            }
            inside = true;
            if shape.button {
                button = Some(index);
            }
        }
        inside.then_some(button)
    }
}

#[derive(Default)]
pub(crate) struct NativeHoverEngine {
    windows: HashMap<String, HoverWindow>,
    scope_states: HashMap<String, bool>,
    point: Option<(i32, i32)>,
    capture: Option<String>,
    buttons_down: u8,
}

type HoverOwner = (String, isize, Option<String>);

impl NativeHoverEngine {
    pub(crate) fn point(&self) -> Option<(i32, i32)> {
        self.point
    }

    pub(crate) fn buttons_down(&self) -> u8 {
        self.buttons_down
    }

    pub(crate) fn has_windows(&self) -> bool {
        !self.windows.is_empty()
    }

    pub(crate) fn window_hwnd(&self, label: &str) -> Option<isize> {
        self.windows.get(label).map(|window| window.hwnd)
    }

    /// Stores a page's newest shapes. Returns false for an out-of-order publish
    /// from the same page instance, which must not replace newer shapes.
    pub(crate) fn publish(
        &mut self,
        label: &str,
        hwnd: isize,
        input: &ButtonHoverShapesInput,
        dpi: u32,
    ) -> Result<bool, String> {
        if !(input.pixel_ratio.is_finite() && input.pixel_ratio > 0.0) {
            return Err("Button hover shapes need a positive pixel ratio.".to_string());
        }
        let scope_active = self.scope_states.get(label).copied().unwrap_or(false);
        let window = self
            .windows
            .entry(label.to_string())
            .or_insert_with(|| HoverWindow::new(hwnd, scope_active));
        if window.hwnd != hwnd {
            // A reopened window with the same label starts from a clean state.
            *window = HoverWindow::new(hwnd, scope_active);
        }
        if window.session == input.session && input.revision <= window.revision {
            return Ok(false);
        }
        // A suspended publish only freezes the window; its last settled shapes
        // stay, so it remains eligible and keeps its current input state.
        if !input.suspended || window.session != input.session {
            let shapes = input
                .shapes
                .iter()
                .take(MAX_SHAPES_PER_WINDOW)
                .filter_map(|shape| compile_shape(shape, input.pixel_ratio))
                .collect::<Vec<_>>();
            window.bounds = shapes
                .iter()
                .map(|shape| shape.bounds)
                .reduce(Bounds::union);
            window.shapes = shapes;
            window.clip = input
                .clip
                .and_then(|clip| Bounds::from_rect(clip.x, clip.y, clip.width, clip.height, input.pixel_ratio));
            window.published_dpi = dpi;
        }
        window.session = input.session.clone();
        window.revision = input.revision;
        window.enabled = input.enabled;
        window.suspended = input.suspended;
        window.retired = false;
        Ok(true)
    }

    /// Ends one page instance's registration: its Buttons leave and the
    /// window returns to click-through on the next evaluation.
    pub(crate) fn retire(&mut self, label: &str, session: &str) -> bool {
        match self.windows.get_mut(label) {
            Some(window) if window.session == session => {
                window.retired = true;
                window.enabled = false;
                window.suspended = false;
                window.shapes.clear();
                window.bounds = None;
                true
            }
            _ => false,
        }
    }

    pub(crate) fn remove_retired(&mut self, label: &str) {
        if self.windows.get(label).is_some_and(|window| window.retired) {
            self.windows.remove(label);
            if self.capture.as_deref() == Some(label) {
                self.capture = None;
            }
        }
    }

    pub(crate) fn remove_window(&mut self, label: &str) {
        self.windows.remove(label);
        if self.capture.as_deref() == Some(label) {
            self.capture = None;
        }
    }

    /// The scoped-window worker's input rule for this window (false while a
    /// taskbar preview suppresses input, or before the window is registered).
    pub(crate) fn set_scope_active(&mut self, label: &str, active: bool) -> bool {
        let changed = self.scope_states.insert(label.to_string(), active) != Some(active);
        if let Some(window) = self.windows.get_mut(label) {
            window.scope_active = active;
        }
        changed
    }

    pub(crate) fn forget_scope(&mut self, label: &str) {
        self.scope_states.remove(label);
        if let Some(window) = self.windows.get_mut(label) {
            window.scope_active = false;
        }
    }

    pub(crate) fn process<E: HoverEnvironment>(&mut self, env: &E, inputs: &[HoverInput]) -> Vec<HoverWindowUpdate> {
        let frames = self
            .windows
            .iter()
            .filter(|(_, window)| window.enabled && window.scope_active && !window.retired && window.bounds.is_some())
            .filter_map(|(label, window)| {
                env.frame(window.hwnd, window.published_dpi)
                    .filter(|frame| frame.x.is_finite() && frame.y.is_finite() && frame.scale.is_finite() && frame.scale > 0.0)
                    .map(|frame| (label.clone(), frame))
            })
            .collect::<HashMap<_, _>>();
        let before = self
            .windows
            .iter()
            .map(|(label, window)| (label.clone(), window.inside))
            .collect::<HashMap<_, _>>();
        let mut transitions: HashMap<String, Vec<HoverTransition>> = HashMap::new();

        for input in inputs {
            match *input {
                HoverInput::Refresh => {
                    if let Some((x, y)) = self.point {
                        self.step(env, &frames, x as f64 + 0.5, y as f64 + 0.5, &mut transitions);
                    }
                }
                HoverInput::Move(x, y) => self.sweep(env, &frames, x, y, &mut transitions),
                HoverInput::ButtonDown(button, x, y) => {
                    self.sweep(env, &frames, x, y, &mut transitions);
                    if self.buttons_down == 0 {
                        // A press that starts on a FlowCell shape keeps that
                        // window accepting input (and its hover frozen) until
                        // every button is released, like native mouse capture.
                        self.capture = self
                            .windows
                            .iter()
                            .find(|(label, window)| window.inside && !window.suspended && frames.contains_key(*label))
                            .map(|(label, _)| label.clone());
                    }
                    self.buttons_down |= button;
                }
                HoverInput::ButtonUp(button, x, y) => {
                    self.sweep(env, &frames, x, y, &mut transitions);
                    self.buttons_down &= !button;
                    if self.buttons_down == 0 && self.capture.take().is_some() {
                        self.step(env, &frames, x as f64 + 0.5, y as f64 + 0.5, &mut transitions);
                    }
                }
            }
        }

        let capture = self.capture.clone();
        self.windows
            .iter_mut()
            .map(|(label, window)| {
                let eligible = frames.contains_key(label);
                let mut list = transitions.remove(label).unwrap_or_default();
                if !eligible {
                    if let Some(old) = window.hovered.take() {
                        list.push(HoverTransition { key: old, entered: false });
                    }
                    window.inside = false;
                }
                let captured = capture.as_deref() == Some(label.as_str());
                window.input = eligible
                    && (captured || if window.suspended { window.input } else { window.inside });
                let notify = !list.is_empty() || before.get(label).copied() != Some(window.inside);
                HoverWindowUpdate {
                    label: label.clone(),
                    hwnd: window.hwnd,
                    input: window.input,
                    event: notify.then(|| NativeButtonHoverEvent {
                        label: label.clone(),
                        revision: window.revision,
                        transitions: list,
                        hovered: window.hovered.clone(),
                        inside: window.inside,
                    }),
                    retired: window.retired,
                }
            })
            .collect()
    }

    /// Walks the straight path from the previous cursor point so a shape the
    /// cursor crossed between two input samples still enters and leaves.
    fn sweep<E: HoverEnvironment>(
        &mut self,
        env: &E,
        frames: &HashMap<String, HoverFrame>,
        x: i32,
        y: i32,
        transitions: &mut HashMap<String, Vec<HoverTransition>>,
    ) {
        let to = (x as f64 + 0.5, y as f64 + 0.5);
        let from = self
            .point
            .map_or(to, |(px, py)| (px as f64 + 0.5, py as f64 + 0.5));
        self.point = Some((x, y));
        let dx = to.0 - from.0;
        let dy = to.1 - from.1;
        let distance = dx.abs().max(dy.abs());
        let mut samples = 1usize;
        if distance > SEGMENT_SAMPLE_STEP_PX {
            let path = Bounds {
                left: from.0.min(to.0),
                top: from.1.min(to.1),
                right: from.0.max(to.0),
                bottom: from.1.max(to.1),
            };
            let crosses_shapes = frames.iter().any(|(label, frame)| {
                self.windows
                    .get(label)
                    .and_then(|window| window.bounds)
                    .is_some_and(|bounds| bounds.to_screen(*frame).intersects(&path))
            });
            if crosses_shapes {
                samples = ((distance / SEGMENT_SAMPLE_STEP_PX).ceil() as usize).clamp(1, MAX_SEGMENT_SAMPLES);
            }
        }
        for index in 1..=samples {
            let t = index as f64 / samples as f64;
            self.step(env, frames, from.0 + dx * t, from.1 + dy * t, transitions);
        }
    }

    fn step<E: HoverEnvironment>(
        &mut self,
        env: &E,
        frames: &HashMap<String, HoverFrame>,
        screen_x: f64,
        screen_y: f64,
        transitions: &mut HashMap<String, Vec<HoverTransition>>,
    ) {
        let mut hits: Vec<HoverOwner> = Vec::new();
        for (label, window) in &self.windows {
            if window.suspended {
                continue;
            }
            let Some(frame) = frames.get(label) else { continue };
            let local_x = (screen_x - frame.x) / frame.scale;
            let local_y = (screen_y - frame.y) / frame.scale;
            if let Some(button) = window.hit(local_x, local_y) {
                hits.push((label.clone(), window.hwnd, button.map(|index| window.shapes[index].key.clone())));
            }
        }
        // Overlapping Button windows: only the highest one owns the point, so a
        // covered window behind it never shows hover or takes input there.
        let owner = if hits.len() > 1 {
            let hwnds = hits.iter().map(|(_, hwnd, _)| *hwnd).collect::<Vec<_>>();
            let top = env.topmost(&hwnds);
            hits.into_iter().find(|(_, hwnd, _)| *hwnd == top)
        } else {
            hits.pop()
        };

        let capture = self.capture.as_deref();
        for (label, window) in self.windows.iter_mut() {
            let eligible = frames.contains_key(label);
            if eligible && (window.suspended || capture == Some(label.as_str())) {
                continue;
            }
            let (inside, hovered) = match &owner {
                Some((owner_label, _, button)) if owner_label == label => (true, button.clone()),
                _ => (false, None),
            };
            if hovered != window.hovered {
                let list = transitions.entry(label.clone()).or_default();
                if let Some(old) = window.hovered.take() {
                    list.push(HoverTransition { key: old, entered: false });
                }
                if let Some(new) = hovered.clone() {
                    list.push(HoverTransition { key: new, entered: true });
                }
                window.hovered = hovered;
            }
            window.inside = inside;
        }
    }
}

// ---------------------------------------------------------------------------
// Windows: mouse hook, worker cycle, native click-through and page events.
// ---------------------------------------------------------------------------

#[cfg(windows)]
pub(crate) use native::*;

#[cfg(windows)]
mod native {
    use super::*;
    use std::collections::VecDeque;
    use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
    use std::sync::{Condvar, LazyLock, Mutex};
    use std::time::Duration;
    use tauri::{AppHandle, Emitter};
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::ClientToScreen;
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Threading::{
        GetCurrentThread, GetCurrentThreadId, SetThreadPriority, THREAD_PRIORITY_TIME_CRITICAL,
    };
    use windows_sys::Win32::UI::HiDpi::GetDpiForWindow;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON, VK_XBUTTON1, VK_XBUTTON2,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetCursorPos, GetMessageW, GetTopWindow, GetWindow,
        GetWindowLongPtrW, IsIconic, IsWindow, IsWindowVisible, PostThreadMessageW, SetWindowLongPtrW,
        SetWindowPos, SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx, GWL_EXSTYLE,
        GW_HWNDNEXT, HC_ACTION, MSG, MSLLHOOKSTRUCT, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOSIZE, SWP_NOZORDER, WH_MOUSE_LL, WM_APP, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN,
        WM_MBUTTONUP, WM_MOUSEMOVE, WM_RBUTTONDOWN, WM_RBUTTONUP, WM_XBUTTONDOWN, WM_XBUTTONUP,
        WS_EX_LAYERED, WS_EX_TRANSPARENT,
    };

    const MAX_QUEUED_INPUTS: usize = 1024;
    /// How long a button press waits in the hook for the worker to apply the
    /// moves before it, so a click right after entering a Button lands on it.
    const PRESS_APPLY_WAIT: Duration = Duration::from_millis(20);
    const WM_REINSTALL_MOUSE_HOOK: u32 = WM_APP + 0x31;
    /// Idle checks with cursor movement but no hook input before reinstalling.
    const SILENT_HOOK_TICKS: u32 = 3;

    static ENGINE: LazyLock<Mutex<NativeHoverEngine>> = LazyLock::new(Default::default);
    static INBOX: LazyLock<HookInbox> = LazyLock::new(Default::default);
    static HOOK_THREAD_ID: AtomicU32 = AtomicU32::new(0);
    static HOOK_EVENTS: AtomicU64 = AtomicU64::new(0);

    #[derive(Default)]
    struct InboxQueue {
        inputs: VecDeque<HoverInput>,
        pushed: u64,
    }

    #[derive(Default)]
    struct HookInbox {
        queue: Mutex<InboxQueue>,
        wake: Condvar,
        applied: Mutex<u64>,
        applied_wake: Condvar,
    }

    impl HookInbox {
        fn push(&self, input: HoverInput) -> u64 {
            let Ok(mut queue) = self.queue.lock() else { return 0 };
            if queue.inputs.len() >= MAX_QUEUED_INPUTS {
                // Drop the oldest move: the path sweep spans the gap, and
                // button transitions are never dropped.
                match queue.inputs.iter().position(|queued| matches!(queued, HoverInput::Move(..))) {
                    Some(index) => {
                        queue.inputs.remove(index);
                    }
                    None => {
                        queue.inputs.pop_front();
                    }
                }
            }
            queue.inputs.push_back(input);
            queue.pushed += 1;
            let sequence = queue.pushed;
            drop(queue);
            self.wake.notify_one();
            sequence
        }

        fn wait(&self, timeout: Duration) -> (Vec<HoverInput>, u64) {
            let Ok(queue) = self.queue.lock() else { return (Vec::new(), 0) };
            let Ok((mut queue, _)) = self
                .wake
                .wait_timeout_while(queue, timeout, |queue| queue.inputs.is_empty())
            else {
                return (Vec::new(), 0);
            };
            let inputs = queue.inputs.drain(..).collect();
            (inputs, queue.pushed)
        }

        fn mark_applied(&self, sequence: u64) {
            if let Ok(mut applied) = self.applied.lock() {
                if sequence > *applied {
                    *applied = sequence;
                }
            }
            self.applied_wake.notify_all();
        }

        fn wait_applied(&self, sequence: u64) {
            let Ok(applied) = self.applied.lock() else { return };
            let _ = self
                .applied_wake
                .wait_timeout_while(applied, PRESS_APPLY_WAIT, |applied| *applied < sequence);
        }
    }

    unsafe extern "system" fn mouse_hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        if code == HC_ACTION as i32 && lparam != 0 {
            let info = &*(lparam as *const MSLLHOOKSTRUCT);
            let (x, y) = (info.pt.x, info.pt.y);
            let x_button = if (info.mouseData >> 16) & 0xffff == 2 { BUTTON_X << 1 } else { BUTTON_X };
            let input = match wparam as u32 {
                WM_MOUSEMOVE => Some(HoverInput::Move(x, y)),
                WM_LBUTTONDOWN => Some(HoverInput::ButtonDown(BUTTON_LEFT, x, y)),
                WM_RBUTTONDOWN => Some(HoverInput::ButtonDown(BUTTON_RIGHT, x, y)),
                WM_MBUTTONDOWN => Some(HoverInput::ButtonDown(BUTTON_MIDDLE, x, y)),
                WM_XBUTTONDOWN => Some(HoverInput::ButtonDown(x_button, x, y)),
                WM_LBUTTONUP => Some(HoverInput::ButtonUp(BUTTON_LEFT, x, y)),
                WM_RBUTTONUP => Some(HoverInput::ButtonUp(BUTTON_RIGHT, x, y)),
                WM_MBUTTONUP => Some(HoverInput::ButtonUp(BUTTON_MIDDLE, x, y)),
                WM_XBUTTONUP => Some(HoverInput::ButtonUp(x_button, x, y)),
                _ => None,
            };
            if let Some(input) = input {
                HOOK_EVENTS.fetch_add(1, Ordering::Relaxed);
                let sequence = INBOX.push(input);
                if matches!(input, HoverInput::ButtonDown(..)) && sequence != 0 {
                    INBOX.wait_applied(sequence);
                }
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
    }

    /// Installs the low-level mouse hook on its own high-priority thread. Its
    /// callback only queues the point, so a busy FlowCell never slows the mouse.
    pub(crate) fn start_mouse_hook_thread() {
        let _ = std::thread::Builder::new()
            .name("flowcell-mouse-hook".to_string())
            .spawn(|| unsafe {
                SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL);
                let module = GetModuleHandleW(std::ptr::null());
                let mut message: MSG = std::mem::zeroed();
                // Create this thread's queue before publishing its id.
                windows_sys::Win32::UI::WindowsAndMessaging::PeekMessageW(
                    &mut message,
                    std::ptr::null_mut(),
                    0,
                    0,
                    windows_sys::Win32::UI::WindowsAndMessaging::PM_NOREMOVE,
                );
                HOOK_THREAD_ID.store(GetCurrentThreadId(), Ordering::SeqCst);
                let mut hook = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook_proc), module, 0);
                while GetMessageW(&mut message, std::ptr::null_mut(), 0, 0) > 0 {
                    if message.message == WM_REINSTALL_MOUSE_HOOK {
                        if !hook.is_null() {
                            UnhookWindowsHookEx(hook);
                        }
                        hook = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook_proc), module, 0);
                        continue;
                    }
                    TranslateMessage(&message);
                    DispatchMessageW(&message);
                }
                if !hook.is_null() {
                    UnhookWindowsHookEx(hook);
                }
            });
    }

    struct Win32HoverEnvironment;

    impl HoverEnvironment for Win32HoverEnvironment {
        fn frame(&self, hwnd: isize, published_dpi: u32) -> Option<HoverFrame> {
            let handle = hwnd as HWND;
            unsafe {
                if IsWindow(handle) == 0 || IsWindowVisible(handle) == 0 || IsIconic(handle) != 0 {
                    return None;
                }
                let mut origin = POINT { x: 0, y: 0 };
                if ClientToScreen(handle, &mut origin) == 0 {
                    return None;
                }
                let dpi = GetDpiForWindow(handle);
                let scale = if published_dpi > 0 && dpi > 0 {
                    dpi as f64 / published_dpi as f64
                } else {
                    1.0
                };
                Some(HoverFrame { x: origin.x as f64, y: origin.y as f64, scale })
            }
        }

        fn topmost(&self, hwnds: &[isize]) -> isize {
            topmost_window(hwnds)
        }
    }

    /// The highest of `hwnds` in the desktop Z order.
    pub(crate) fn topmost_window(hwnds: &[isize]) -> isize {
        let mut current = unsafe { GetTopWindow(std::ptr::null_mut()) };
        for _ in 0..8192 {
            if current.is_null() {
                break;
            }
            if hwnds.contains(&(current as isize)) {
                return current as isize;
            }
            current = unsafe { GetWindow(current, GW_HWNDNEXT) };
        }
        hwnds.first().copied().unwrap_or(0)
    }

    /// Mirrors tao's own click-through switch (WS_EX_TRANSPARENT | WS_EX_LAYERED
    /// plus a frame refresh) without a round trip through the page. tao keeps
    /// these windows flagged click-through, so if it ever rewrites the style the
    /// window fails safe to click-through and the next check restores input.
    fn apply_native_input(hwnd: isize, accept: bool) {
        let handle = hwnd as HWND;
        unsafe {
            if IsWindow(handle) == 0 {
                return;
            }
            let style = GetWindowLongPtrW(handle, GWL_EXSTYLE) as u32;
            let click_through = WS_EX_TRANSPARENT | WS_EX_LAYERED;
            let desired = if accept { style & !click_through } else { style | click_through };
            if desired == style {
                return;
            }
            SetWindowLongPtrW(handle, GWL_EXSTYLE, desired as isize);
            SetWindowPos(
                handle,
                std::ptr::null_mut(),
                0,
                0,
                0,
                0,
                SWP_NOZORDER | SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }

    fn physical_buttons_down() -> u8 {
        let down = |key: u16| unsafe { GetAsyncKeyState(key as i32) } as u16 & 0x8000 != 0;
        let mut mask = 0;
        if down(VK_LBUTTON) { mask |= BUTTON_LEFT; }
        if down(VK_RBUTTON) { mask |= BUTTON_RIGHT; }
        if down(VK_MBUTTON) { mask |= BUTTON_MIDDLE; }
        if down(VK_XBUTTON1) { mask |= BUTTON_X; }
        if down(VK_XBUTTON2) { mask |= BUTTON_X << 1; }
        mask
    }

    fn with_engine<T>(action: impl FnOnce(&mut NativeHoverEngine) -> T) -> Option<T> {
        ENGINE.lock().ok().map(|mut engine| action(&mut engine))
    }

    pub(crate) fn publish_window_shapes(
        label: &str,
        hwnd: isize,
        input: &ButtonHoverShapesInput,
    ) -> Result<(), String> {
        let dpi = unsafe { GetDpiForWindow(hwnd as HWND) };
        let accepted = with_engine(|engine| engine.publish(label, hwnd, input, dpi))
            .ok_or("Native hover registry lock failed.")??;
        if accepted {
            INBOX.push(HoverInput::Refresh);
        }
        Ok(())
    }

    pub(crate) fn cached_window_hwnd(label: &str) -> Option<isize> {
        with_engine(|engine| engine.window_hwnd(label))
            .flatten()
            .filter(|hwnd| unsafe { IsWindow(*hwnd as HWND) } != 0)
    }

    pub(crate) fn retire_window_shapes(label: &str, session: &str) {
        if with_engine(|engine| engine.retire(label, session)) == Some(true) {
            INBOX.push(HoverInput::Refresh);
        }
    }

    pub(crate) fn set_window_scope_active(label: &str, active: bool) {
        if with_engine(|engine| engine.set_scope_active(label, active)) == Some(true) {
            INBOX.push(HoverInput::Refresh);
        }
    }

    pub(crate) fn forget_window_scope(label: &str) {
        if with_engine(|engine| engine.forget_scope(label)).is_some() {
            INBOX.push(HoverInput::Refresh);
        }
    }

    /// One native input worker cycle: waits for hook input (or the idle check),
    /// hit-tests the queued path, switches click-through and emits page events.
    pub(crate) fn run_hover_cycle(app: &AppHandle, idle_check: Duration) {
        let (mut inputs, sequence) = INBOX.wait(idle_check);
        let (point, buttons_down, has_windows) =
            with_engine(|engine| (engine.point(), engine.buttons_down(), engine.has_windows()))
                .unwrap_or((None, 0, false));
        if !has_windows {
            INBOX.mark_applied(sequence);
            return;
        }
        let idle = inputs.is_empty();
        let positioned = inputs.iter().any(|input| !matches!(input, HoverInput::Refresh));
        if idle || (point.is_none() && !positioned) {
            // Stay in step with moves the hook cannot see (SetCursorPos, pen
            // hover, a hook Windows removed), windows that moved under a still
            // cursor, and releases that never reached the hook.
            let mut cursor = POINT { x: 0, y: 0 };
            if unsafe { GetCursorPos(&mut cursor) } != 0 {
                let current = (cursor.x, cursor.y);
                if point != Some(current) {
                    inputs.insert(0, HoverInput::Move(cursor.x, cursor.y));
                    if idle {
                        note_silent_hook();
                    }
                }
                let released = buttons_down & !physical_buttons_down();
                if idle && released != 0 {
                    inputs.push(HoverInput::ButtonUp(released, cursor.x, cursor.y));
                }
            }
            if idle {
                inputs.push(HoverInput::Refresh);
            }
        }

        let Some(updates) = with_engine(|engine| engine.process(&Win32HoverEnvironment, &inputs)) else {
            INBOX.mark_applied(sequence);
            return;
        };
        for update in &updates {
            if unsafe { IsWindow(update.hwnd as HWND) } == 0 {
                let _ = with_engine(|engine| engine.remove_window(&update.label));
                continue;
            }
            apply_native_input(update.hwnd, update.input);
            if let Some(event) = &update.event {
                let _ = app.emit_to(update.label.as_str(), NATIVE_BUTTON_HOVER_EVENT, event.clone());
            }
            if update.retired {
                let _ = with_engine(|engine| engine.remove_retired(&update.label));
            }
        }
        INBOX.mark_applied(sequence);
    }

    static LAST_HOOK_EVENTS: AtomicU64 = AtomicU64::new(0);
    static SILENT_TICKS: AtomicU32 = AtomicU32::new(0);

    /// The cursor moved during an idle check without any hook input: Windows
    /// may have removed the hook after a stall, so reinstall it.
    fn note_silent_hook() {
        let events = HOOK_EVENTS.load(Ordering::Relaxed);
        if LAST_HOOK_EVENTS.swap(events, Ordering::Relaxed) != events {
            SILENT_TICKS.store(0, Ordering::Relaxed);
            return;
        }
        if SILENT_TICKS.fetch_add(1, Ordering::Relaxed) + 1 < SILENT_HOOK_TICKS {
            return;
        }
        SILENT_TICKS.store(0, Ordering::Relaxed);
        let thread = HOOK_THREAD_ID.load(Ordering::SeqCst);
        if thread != 0 {
            unsafe {
                PostThreadMessageW(thread, WM_REINSTALL_MOUSE_HOOK, 0, 0);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestEnvironment {
        frames: HashMap<isize, HoverFrame>,
        /// Highest first.
        z_order: Vec<isize>,
    }

    impl TestEnvironment {
        fn new() -> Self {
            Self { frames: HashMap::new(), z_order: Vec::new() }
        }

        fn window(mut self, hwnd: isize, x: f64, y: f64, scale: f64) -> Self {
            self.frames.insert(hwnd, HoverFrame { x, y, scale });
            self.z_order.push(hwnd);
            self
        }
    }

    impl HoverEnvironment for TestEnvironment {
        fn frame(&self, hwnd: isize, _published_dpi: u32) -> Option<HoverFrame> {
            self.frames.get(&hwnd).copied()
        }

        fn topmost(&self, hwnds: &[isize]) -> isize {
            self.z_order.iter().copied().find(|hwnd| hwnds.contains(hwnd)).unwrap_or(hwnds[0])
        }
    }

    fn rect(key: &str, x: f64, y: f64, width: f64, height: f64) -> HoverShapeInput {
        HoverShapeInput {
            key: key.to_string(),
            button: true,
            ignore_clip: false,
            geometry: HoverGeometryInput::Rect { x, y, width, height, radii: None },
        }
    }

    fn shapes(revision: u64, pixel_ratio: f64, shapes: Vec<HoverShapeInput>) -> ButtonHoverShapesInput {
        ButtonHoverShapesInput {
            session: "page".to_string(),
            revision,
            pixel_ratio,
            enabled: true,
            suspended: false,
            clip: None,
            shapes,
        }
    }

    fn compiled(shape: HoverShapeInput) -> HitShape {
        compile_shape(&shape, 1.0).expect("shape compiles")
    }

    fn engine_with(label: &str, hwnd: isize, input: ButtonHoverShapesInput) -> NativeHoverEngine {
        let mut engine = NativeHoverEngine::default();
        engine.set_scope_active(label, true);
        assert!(engine.publish(label, hwnd, &input, 96).unwrap());
        engine
    }

    fn update<'a>(updates: &'a [HoverWindowUpdate], label: &str) -> &'a HoverWindowUpdate {
        updates.iter().find(|update| update.label == label).expect("window update")
    }

    fn transitions(updates: &[HoverWindowUpdate], label: &str) -> Vec<(String, bool)> {
        update(updates, label)
            .event
            .as_ref()
            .map(|event| event.transitions.iter().map(|t| (t.key.clone(), t.entered)).collect())
            .unwrap_or_default()
    }

    fn entered(key: &str) -> (String, bool) {
        (key.to_string(), true)
    }

    fn left(key: &str) -> (String, bool) {
        (key.to_string(), false)
    }

    #[test]
    fn rect_shapes_hit_their_area_with_half_open_edges() {
        let shape = compiled(rect("a", 10.0, 20.0, 30.0, 10.0));
        assert!(shape.contains(10.0, 20.0));
        assert!(shape.contains(39.9, 29.9));
        assert!(!shape.contains(40.0, 25.0));
        assert!(!shape.contains(25.0, 30.0));
        assert!(!shape.contains(9.9, 25.0));
    }

    #[test]
    fn rounded_corners_exclude_the_area_outside_each_curve() {
        let mut input = rect("a", 0.0, 0.0, 100.0, 40.0);
        input.geometry = HoverGeometryInput::Rect {
            x: 0.0,
            y: 0.0,
            width: 100.0,
            height: 40.0,
            radii: Some([10.0, 10.0, 10.0, 10.0, 0.0, 0.0, 20.0, 20.0]),
        };
        let shape = compiled(input);
        assert!(!shape.contains(1.0, 1.0), "outside the top-left curve");
        assert!(shape.contains(4.0, 4.0), "inside the top-left curve");
        assert!(!shape.contains(99.0, 1.0), "outside the top-right curve");
        assert!(shape.contains(99.5, 39.5), "square bottom-right corner");
        assert!(!shape.contains(3.0, 37.0), "outside the larger bottom-left curve");
        assert!(shape.contains(50.0, 20.0));
    }

    #[test]
    fn oversized_radii_shrink_into_a_pill_like_css() {
        let radii = normalize_corner_radii(100.0, 40.0, [1600.0; 8]).unwrap();
        // Every radius scales by the same factor: 40 / 3200.
        assert!(radii.iter().all(|value| (*value - 20.0).abs() < 1e-9));
        assert_eq!(normalize_corner_radii(10.0, 10.0, [0.0; 8]), None);
        let mut input = rect("pill", 0.0, 0.0, 100.0, 40.0);
        input.geometry = HoverGeometryInput::Rect { x: 0.0, y: 0.0, width: 100.0, height: 40.0, radii: Some([1600.0; 8]) };
        let shape = compiled(input);
        assert!(!shape.contains(2.0, 2.0));
        assert!(shape.contains(20.0, 2.0));
        assert!(shape.contains(50.0, 39.0));
    }

    #[test]
    fn polygon_holes_follow_the_fill_rule() {
        let outer = vec![[0.0, 0.0], [100.0, 0.0], [100.0, 100.0], [0.0, 100.0]];
        let inner_same = vec![[25.0, 25.0], [75.0, 25.0], [75.0, 75.0], [25.0, 75.0]];
        let inner_reversed = inner_same.iter().rev().copied().collect::<Vec<_>>();
        let polygon = |contours: Vec<Vec<[f64; 2]>>, even_odd: bool| {
            compiled(HoverShapeInput {
                key: "ring".to_string(),
                button: true,
                ignore_clip: false,
                geometry: HoverGeometryInput::Polygon { contours, even_odd },
            })
        };

        let even_odd = polygon(vec![outer.clone(), inner_same.clone()], true);
        assert!(even_odd.contains(10.0, 50.0), "ring is filled");
        assert!(!even_odd.contains(50.0, 50.0), "evenodd hole");

        let nonzero_hole = polygon(vec![outer.clone(), inner_reversed], false);
        assert!(nonzero_hole.contains(10.0, 50.0));
        assert!(!nonzero_hole.contains(50.0, 50.0), "reversed inner outline is a nonzero hole");

        let nonzero_filled = polygon(vec![outer.clone(), inner_same], false);
        assert!(nonzero_filled.contains(50.0, 50.0), "same-direction outline stays filled");

        let triangle = polygon(vec![vec![[0.0, 0.0], [100.0, 0.0], [0.0, 100.0]]], false);
        assert!(triangle.contains(10.0, 10.0));
        assert!(!triangle.contains(90.0, 90.0));
    }

    #[test]
    fn invalid_shapes_are_dropped() {
        assert!(compile_shape(&rect("a", 0.0, 0.0, 0.0, 10.0), 1.0).is_none());
        assert!(compile_shape(&rect("a", f64::NAN, 0.0, 10.0, 10.0), 1.0).is_none());
        let degenerate = HoverShapeInput {
            key: "line".to_string(),
            button: true,
            ignore_clip: false,
            geometry: HoverGeometryInput::Polygon { contours: vec![vec![[0.0, 0.0], [10.0, 0.0]]], even_odd: false },
        };
        assert!(compile_shape(&degenerate, 1.0).is_none());
    }

    #[test]
    fn page_payload_uses_camel_case_and_tagged_geometry() {
        let payload: ButtonHoverShapesInput = serde_json::from_value(serde_json::json!({
            "session": "s1",
            "revision": 3,
            "pixelRatio": 1.25,
            "suspended": true,
            "clip": { "x": 0, "y": 0, "width": 50, "height": 40 },
            "shapes": [
                { "key": "k1", "button": true, "geometry": { "kind": "rect", "x": 1, "y": 2, "width": 3, "height": 4, "radii": [1,1,1,1,1,1,1,1] } },
                { "key": "k2", "ignoreClip": true, "geometry": { "kind": "polygon", "contours": [[[0,0],[1,0],[1,1]]], "evenOdd": true } }
            ]
        }))
        .unwrap();
        assert!(payload.enabled, "enabled defaults to true");
        assert!(payload.suspended);
        assert_eq!(payload.shapes.len(), 2);
        assert!(payload.shapes[1].ignore_clip && !payload.shapes[1].button);
        let event = serde_json::to_value(NativeButtonHoverEvent {
            label: "w".to_string(),
            revision: 3,
            transitions: vec![HoverTransition { key: "k1".to_string(), entered: true }],
            hovered: Some("k1".to_string()),
            inside: true,
        })
        .unwrap();
        assert_eq!(event["transitions"][0]["entered"], true);
        assert_eq!(event["hovered"], "k1");
    }

    #[test]
    fn hover_enters_and_leaves_on_the_first_move_and_toggles_input() {
        let env = TestEnvironment::new().window(1, 100.0, 100.0, 1.0);
        let mut engine = engine_with("pop", 1, shapes(1, 1.0, vec![rect("a", 10.0, 10.0, 20.0, 20.0)]));

        let updates = engine.process(&env, &[HoverInput::Move(105, 105)]);
        assert!(!update(&updates, "pop").input);
        assert_eq!(update(&updates, "pop").event, None, "nothing changed outside the shape");

        let updates = engine.process(&env, &[HoverInput::Move(115, 115)]);
        assert_eq!(transitions(&updates, "pop"), vec![entered("a")]);
        let pop = update(&updates, "pop");
        assert!(pop.input);
        assert_eq!(pop.event.as_ref().unwrap().hovered.as_deref(), Some("a"));

        let updates = engine.process(&env, &[HoverInput::Move(116, 116)]);
        assert_eq!(update(&updates, "pop").event, None, "moving inside emits nothing");

        let updates = engine.process(&env, &[HoverInput::Move(131, 116)]);
        assert_eq!(transitions(&updates, "pop"), vec![left("a")]);
        assert!(!update(&updates, "pop").input);
    }

    #[test]
    fn a_fast_swipe_across_a_small_button_still_enters_and_leaves() {
        let env = TestEnvironment::new().window(1, 0.0, 0.0, 1.0);
        let mut engine = engine_with("pop", 1, shapes(1, 1.0, vec![rect("tiny", 50.0, 50.0, 4.0, 4.0)]));
        engine.process(&env, &[HoverInput::Move(0, 52)]);
        // One input sample jumps clean over the 4 px Button.
        let updates = engine.process(&env, &[HoverInput::Move(200, 52)]);
        assert_eq!(transitions(&updates, "pop"), vec![entered("tiny"), left("tiny")]);
        assert!(!update(&updates, "pop").input, "the swipe ended in a gap");
        assert_eq!(update(&updates, "pop").event.as_ref().unwrap().hovered, None);
    }

    #[test]
    fn moving_between_buttons_leaves_one_before_entering_the_next() {
        let env = TestEnvironment::new().window(1, 0.0, 0.0, 1.0);
        let mut engine = engine_with(
            "pop",
            1,
            shapes(1, 1.0, vec![rect("a", 0.0, 0.0, 10.0, 10.0), rect("b", 10.0, 0.0, 10.0, 10.0)]),
        );
        engine.process(&env, &[HoverInput::Move(5, 5)]);
        let updates = engine.process(&env, &[HoverInput::Move(15, 5)]);
        assert_eq!(transitions(&updates, "pop"), vec![left("a"), entered("b")]);
        assert!(update(&updates, "pop").input);
    }

    #[test]
    fn controls_take_input_without_a_button_hover() {
        let env = TestEnvironment::new().window(1, 0.0, 0.0, 1.0);
        let mut field = rect("field", 0.0, 0.0, 20.0, 10.0);
        field.button = false;
        let mut engine = engine_with("pop", 1, shapes(1, 1.0, vec![field]));
        let updates = engine.process(&env, &[HoverInput::Move(5, 5)]);
        let pop = update(&updates, "pop");
        assert!(pop.input);
        let event = pop.event.as_ref().unwrap();
        assert!(event.inside && event.transitions.is_empty() && event.hovered.is_none());
    }

    #[test]
    fn the_clip_rectangle_limits_every_shape_but_the_close_control() {
        let env = TestEnvironment::new().window(1, 0.0, 0.0, 1.0);
        let mut close = rect("close", 40.0, 0.0, 10.0, 10.0);
        close.button = false;
        close.ignore_clip = true;
        let mut input = shapes(1, 1.0, vec![rect("a", 0.0, 0.0, 50.0, 10.0), close]);
        input.clip = Some(HoverRectInput { x: 0.0, y: 0.0, width: 30.0, height: 10.0 });
        let mut engine = engine_with("pop", 1, input);
        let updates = engine.process(&env, &[HoverInput::Move(35, 5)]);
        assert!(!update(&updates, "pop").input, "outside the clip");
        let updates = engine.process(&env, &[HoverInput::Move(45, 5)]);
        assert!(update(&updates, "pop").input, "close control ignores the clip");
        assert!(transitions(&updates, "pop").is_empty());
    }

    #[test]
    fn scaling_maps_css_shapes_to_physical_cursor_pixels() {
        for (pixel_ratio, dpi) in [(1.0, 96u32), (1.25, 120), (1.5, 144), (2.0, 192)] {
            let env = TestEnvironment::new().window(1, 1000.0, 500.0, 1.0);
            let mut engine = NativeHoverEngine::default();
            engine.set_scope_active("pop", true);
            engine
                .publish("pop", 1, &shapes(1, pixel_ratio, vec![rect("a", 10.0, 10.0, 20.0, 20.0)]), dpi)
                .unwrap();
            let inside = (1000.0 + 29.0 * pixel_ratio) as i32;
            let outside = (1000.0 + 31.0 * pixel_ratio) as i32;
            let row = (500.0 + 20.0 * pixel_ratio) as i32;
            let updates = engine.process(&env, &[HoverInput::Move(inside, row)]);
            assert_eq!(transitions(&updates, "pop"), vec![entered("a")], "ratio {pixel_ratio}");
            let updates = engine.process(&env, &[HoverInput::Move(outside, row)]);
            assert_eq!(transitions(&updates, "pop"), vec![left("a")], "ratio {pixel_ratio}");
        }
    }

    #[test]
    fn a_window_moved_to_another_dpi_scales_its_shapes_until_the_page_republishes() {
        // Published at 125% (120 DPI); the window now sits on a 150% monitor.
        let env = TestEnvironment::new().window(1, -1920.0, 0.0, 144.0 / 120.0);
        let mut engine = NativeHoverEngine::default();
        engine.set_scope_active("pop", true);
        engine.publish("pop", 1, &shapes(1, 1.25, vec![rect("a", 0.0, 0.0, 40.0, 40.0)]), 120).unwrap();
        // CSS 39 px at 150% is physical 58.5 px.
        let updates = engine.process(&env, &[HoverInput::Move(-1920 + 58, 10)]);
        assert_eq!(transitions(&updates, "pop"), vec![entered("a")]);
        let updates = engine.process(&env, &[HoverInput::Move(-1920 + 61, 10)]);
        assert_eq!(transitions(&updates, "pop"), vec![left("a")]);
    }

    #[test]
    fn the_highest_overlapping_window_owns_the_point() {
        let env = TestEnvironment::new().window(2, 0.0, 0.0, 1.0).window(1, 0.0, 0.0, 1.0);
        let mut engine = engine_with("low", 1, shapes(1, 1.0, vec![rect("low-a", 0.0, 0.0, 30.0, 30.0)]));
        engine.set_scope_active("high", true);
        engine.publish("high", 2, &shapes(1, 1.0, vec![rect("high-a", 20.0, 20.0, 30.0, 30.0)]), 96).unwrap();

        let updates = engine.process(&env, &[HoverInput::Move(10, 10)]);
        assert_eq!(transitions(&updates, "low"), vec![entered("low-a")]);
        assert!(update(&updates, "low").input);

        let updates = engine.process(&env, &[HoverInput::Move(25, 25)]);
        assert_eq!(transitions(&updates, "low"), vec![left("low-a")], "covered by the higher window");
        assert!(!update(&updates, "low").input);
        assert_eq!(transitions(&updates, "high"), vec![entered("high-a")]);
        assert!(update(&updates, "high").input);
    }

    #[test]
    fn a_press_keeps_its_window_and_hover_until_release() {
        let env = TestEnvironment::new().window(1, 0.0, 0.0, 1.0);
        let mut engine = engine_with("pop", 1, shapes(1, 1.0, vec![rect("a", 0.0, 0.0, 10.0, 10.0)]));
        engine.process(&env, &[HoverInput::Move(5, 5)]);
        let updates = engine.process(&env, &[HoverInput::ButtonDown(BUTTON_LEFT, 5, 5), HoverInput::Move(40, 40)]);
        assert!(transitions(&updates, "pop").is_empty(), "no leave while pressed");
        assert!(update(&updates, "pop").input, "pressed window keeps input");

        let updates = engine.process(&env, &[HoverInput::ButtonUp(BUTTON_LEFT, 40, 40)]);
        assert_eq!(transitions(&updates, "pop"), vec![left("a")]);
        assert!(!update(&updates, "pop").input);
    }

    #[test]
    fn a_press_that_started_elsewhere_does_not_block_hover() {
        let env = TestEnvironment::new().window(1, 0.0, 0.0, 1.0);
        let mut engine = engine_with("pop", 1, shapes(1, 1.0, vec![rect("a", 0.0, 0.0, 10.0, 10.0)]));
        engine.process(&env, &[HoverInput::Move(50, 50), HoverInput::ButtonDown(BUTTON_LEFT, 50, 50)]);
        let updates = engine.process(&env, &[HoverInput::Move(5, 5)]);
        assert_eq!(transitions(&updates, "pop"), vec![entered("a")]);
        assert!(update(&updates, "pop").input);
    }

    #[test]
    fn scope_and_disabled_windows_leave_and_stay_click_through() {
        let env = TestEnvironment::new().window(1, 0.0, 0.0, 1.0);
        let mut engine = engine_with("pop", 1, shapes(1, 1.0, vec![rect("a", 0.0, 0.0, 10.0, 10.0)]));
        engine.process(&env, &[HoverInput::Move(5, 5)]);

        assert!(engine.set_scope_active("pop", false));
        let updates = engine.process(&env, &[HoverInput::Refresh]);
        assert_eq!(transitions(&updates, "pop"), vec![left("a")]);
        assert!(!update(&updates, "pop").input);
        let updates = engine.process(&env, &[HoverInput::Move(6, 6)]);
        assert!(transitions(&updates, "pop").is_empty());

        engine.set_scope_active("pop", true);
        let updates = engine.process(&env, &[HoverInput::Refresh]);
        assert_eq!(transitions(&updates, "pop"), vec![entered("a")]);

        let mut disabled = shapes(2, 1.0, vec![rect("a", 0.0, 0.0, 10.0, 10.0)]);
        disabled.enabled = false;
        engine.publish("pop", 1, &disabled, 96).unwrap();
        let updates = engine.process(&env, &[HoverInput::Refresh]);
        assert_eq!(transitions(&updates, "pop"), vec![left("a")]);
        assert!(!update(&updates, "pop").input);
    }

    #[test]
    fn an_unregistered_scope_is_never_interactive() {
        let env = TestEnvironment::new().window(1, 0.0, 0.0, 1.0);
        let mut engine = NativeHoverEngine::default();
        engine.publish("pop", 1, &shapes(1, 1.0, vec![rect("a", 0.0, 0.0, 10.0, 10.0)]), 96).unwrap();
        let updates = engine.process(&env, &[HoverInput::Move(5, 5)]);
        assert!(!update(&updates, "pop").input);
        assert!(transitions(&updates, "pop").is_empty());
    }

    #[test]
    fn a_geometry_transition_freezes_hover_until_the_settled_shapes_arrive() {
        let env = TestEnvironment::new().window(1, 0.0, 0.0, 1.0);
        let mut engine = engine_with("pop", 1, shapes(1, 1.0, vec![rect("a", 0.0, 0.0, 10.0, 10.0)]));
        engine.process(&env, &[HoverInput::Move(5, 5)]);
        // The page sends no shapes while suspended; the settled ones stay.
        let mut suspended = shapes(2, 1.0, vec![]);
        suspended.suspended = true;
        engine.publish("pop", 1, &suspended, 96).unwrap();
        let updates = engine.process(&env, &[HoverInput::Move(50, 50)]);
        assert!(transitions(&updates, "pop").is_empty());
        assert!(update(&updates, "pop").input, "suspension keeps the current input state");

        engine.publish("pop", 1, &shapes(3, 1.0, vec![rect("a", 0.0, 0.0, 10.0, 10.0)]), 96).unwrap();
        let updates = engine.process(&env, &[HoverInput::Refresh]);
        assert_eq!(transitions(&updates, "pop"), vec![left("a")]);
        assert!(!update(&updates, "pop").input);
    }

    #[test]
    fn new_shapes_under_a_still_cursor_enter_immediately() {
        let env = TestEnvironment::new().window(1, 0.0, 0.0, 1.0);
        let mut engine = engine_with("fan", 1, shapes(1, 1.0, vec![rect("owner", 0.0, 0.0, 10.0, 10.0)]));
        engine.process(&env, &[HoverInput::Move(25, 5)]);
        // A Fan opened: a child now sits under the cursor.
        engine
            .publish(
                "fan",
                1,
                &shapes(2, 1.0, vec![rect("owner", 0.0, 0.0, 10.0, 10.0), rect("child", 20.0, 0.0, 10.0, 10.0)]),
                96,
            )
            .unwrap();
        let updates = engine.process(&env, &[HoverInput::Refresh]);
        assert_eq!(transitions(&updates, "fan"), vec![entered("child")]);
    }

    #[test]
    fn stale_publishes_from_the_same_page_are_ignored_and_reloads_are_not() {
        let mut engine = NativeHoverEngine::default();
        assert!(engine.publish("pop", 1, &shapes(5, 1.0, vec![]), 96).unwrap());
        assert!(!engine.publish("pop", 1, &shapes(4, 1.0, vec![]), 96).unwrap());
        assert!(!engine.publish("pop", 1, &shapes(5, 1.0, vec![]), 96).unwrap());
        let mut reloaded = shapes(1, 1.0, vec![]);
        reloaded.session = "reloaded".to_string();
        assert!(engine.publish("pop", 1, &reloaded, 96).unwrap());
        assert!(!engine.retire("pop", "page"), "an old page cannot retire the new one");
        assert!(engine.retire("pop", "reloaded"));
        assert!(engine.publish("pop", 1, &shapes(0, 0.0, vec![]), 96).is_err());
    }

    #[test]
    fn retiring_a_window_leaves_its_button_and_restores_click_through() {
        let env = TestEnvironment::new().window(1, 0.0, 0.0, 1.0);
        let mut engine = engine_with("pop", 1, shapes(1, 1.0, vec![rect("a", 0.0, 0.0, 10.0, 10.0)]));
        engine.process(&env, &[HoverInput::Move(5, 5)]);
        assert!(engine.retire("pop", "page"));
        let updates = engine.process(&env, &[HoverInput::Refresh]);
        let pop = update(&updates, "pop");
        assert!(pop.retired && !pop.input);
        assert_eq!(transitions(&updates, "pop"), vec![left("a")]);
        engine.remove_retired("pop");
        assert!(!engine.has_windows());
    }

    #[test]
    fn hidden_windows_leave() {
        let mut env = TestEnvironment::new().window(1, 0.0, 0.0, 1.0);
        let mut engine = engine_with("pop", 1, shapes(1, 1.0, vec![rect("a", 0.0, 0.0, 10.0, 10.0)]));
        engine.process(&env, &[HoverInput::Move(5, 5)]);
        env.frames.clear();
        let updates = engine.process(&env, &[HoverInput::Refresh]);
        assert_eq!(transitions(&updates, "pop"), vec![left("a")]);
        assert!(!update(&updates, "pop").input);
    }
}
