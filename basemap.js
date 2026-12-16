// ------------------------------------------------------------
// MAP STARTING POSITION, ZOOM, AND MOVEMENT RESTRICTIONS
// ------------------------------------------------------------
// Chosen starting map centre (latitude, longitude).
const Campus_Centerpoint = [43.471651, -80.545690];
const START_ZOOM = 15.5; // Starting zoom and maximum permitted zoom-out

// Limits how far users can pan when zoomed in.
const CAMPUS_BOUNDS = L.latLngBounds(
    [43.4570, -80.5659], // Southwest
    [43.4890, -80.5219]  // Northeast
);

const map = L.map("map", {
    zoomSnap: 0.25,
    zoomDelta: 0.25,
    minZoom: START_ZOOM,
    maxZoom: 19,
    maxBounds: CAMPUS_BOUNDS,
    maxBoundsViscosity: 1.0,
    dragging: false,
    keyboard: false
}).setView(Campus_Centerpoint, START_ZOOM);

map.zoomControl.setPosition("topright");

// At maximum zoom-out, keep the original view in place.
// At closer zooms, allow movement within CAMPUS_BOUNDS.
function updateMapMovement() {
    if (map.getZoom() <= START_ZOOM) {
        map.dragging.disable();
        map.keyboard.disable();
        map.panTo(Campus_Centerpoint, { animate: false });
    } else {
        map.dragging.enable();
        map.keyboard.enable();
    }
}

map.on("zoomend", updateMapMovement);
updateMapMovement();

// OpenStreetMap Humanitarian (HOT) basemap and scale
// Map data by OpenStreetMap contributors; humanitarian style hosted by OSM France.
L.tileLayer("https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png", {
    maxZoom: 19,
    subdomains: "abc",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, Tiles style by <a href="https://www.hotosm.org/">Humanitarian OpenStreetMap Team</a>, hosted by <a href="https://openstreetmap.fr/">OpenStreetMap France</a>'
}).addTo(map);
L.control.scale().addTo(map);

// ------------------------------------------------------------
// AUTOMATIC MARKER SPACING
// ------------------------------------------------------------
// UW Food Services, colleges, and Student Society icons are 40px.
// WUSA has a larger, 60px icon. Maintain an 8px gap for all icons.
const STANDARD_ICON_SIZE = 40;
const WUSA_ICON_SIZE = 60;
const MARKER_GAP_PX = 8;

// Keep original GeoJSON positions unchanged.
const foodMapMarkers = [];

// Each small status badge follows its building marker when Leaflet moves it.
let simulationHoursData = null;
const simulationBadgePaths = {
    open: '<circle cx="8" cy="8" r="5" fill="none" stroke="white" stroke-width="1.4"/><path d="M8 4.5V8l3 2" fill="none" stroke="white" stroke-width="1.4" stroke-linecap="round"/>',
    closing: '<path d="M8 3.5v6" stroke="#222" stroke-width="2" stroke-linecap="round"/><circle cx="8" cy="12" r="1" fill="#222"/>',
    closed: '<path d="m4.5 4.5 7 7m0-7-7 7" stroke="white" stroke-width="2" stroke-linecap="round"/>'
};

function refreshSimulationMarkers() {
    const active = window.FoodSimulation.isActive();
    const time = window.FoodSimulation.getTime();
    for (const entry of foodMapMarkers) {
        const element = entry.marker.getElement();
        if (!element) continue;
        const state = active && entry.locationType === "foodServices"
            ? window.FoodHours.buildingStatus(
                simulationHoursData, entry.properties.BuildingCode, time.date, time.minute
              )
            : "unknown";
        element.classList.toggle("simulation-closed", state === "closed");
        let badge = element.querySelector(".simulation-marker-badge");
        if (state === "unknown") {
            badge?.remove();
            continue;
        }
        if (!badge) {
            badge = document.createElement("span");
            element.appendChild(badge);
        }
        badge.className = "simulation-marker-badge simulation-" + state;
        badge.setAttribute("role", "img");
        badge.setAttribute("aria-label", state === "closing"
            ? "Closing within one hour"
            : state === "open" ? "Scheduled open" : "Scheduled closed");
        badge.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true">'
            + simulationBadgePaths[state] + '</svg>';
    }
}

// The first request may finish before or after Leaflet creates the markers.
function updateSimulationHours() {
    window.FoodHours.ready.then(data => {
        simulationHoursData = data;
        refreshSimulationMarkers();
    }).catch(error => console.warn("Unable to update marker hours:", error));
}
updateSimulationHours();
window.addEventListener("food-hours-update", updateSimulationHours);
window.addEventListener("food-simulation-change", () => {
    refreshSimulationMarkers();
    if (activeFoodPopup) requestFoodPopupReposition(activeFoodPopup.popup);
});
map.on("zoomend moveend", refreshSimulationMarkers);

function registerFoodMapMarker(marker, iconSize = STANDARD_ICON_SIZE, properties = {}, locationType = "") {
    const originalLatLng = marker.getLatLng();

    const leaderLine = L.polyline([], {
        color: "#555555",
        weight: 1.5,
        opacity: 0.7,
        dashArray: "3 4",
        interactive: false
    });

    const originalDot = L.circleMarker(originalLatLng, {
        radius: 2.5,
        color: "#555555",
        weight: 1,
        fillColor: "#ffffff",
        fillOpacity: 1,
        interactive: false
    });

    foodMapMarkers.push({
        marker,
        iconSize,
        originalLatLng,
        leaderLine,
        originalDot,
        properties,
        locationType
    });
    // Marker is not attached to the map yet when it is registered.
    // Leaflet fires 'add' after its icon DOM exists, so draw the badge then.
    marker.on("add", refreshSimulationMarkers);
    refreshSimulationMarkers();
}

// Compare the sizes of both markers to preserve the same pixel gap.
function markersWouldOverlap(candidate, candidateSize, used) {
    const requiredSeparation =
        (candidateSize + used.iconSize) / 2 + MARKER_GAP_PX;

    return (
        Math.abs(candidate.x - used.point.x) < requiredSeparation &&
        Math.abs(candidate.y - used.point.y) < requiredSeparation
    );
}

function findAvailableMarkerPosition(origin, iconSize, usedPositions, markerIndex) {
    const isOccupied = (point) => usedPositions.some(
        used => markersWouldOverlap(point, iconSize, used)
    );

    // Stay at the exact location whenever possible.
    if (!isOccupied(origin)) return origin;

    const startingAngle = markerIndex * 2.399963229728653;

    // Search outward until there is room for the entire marker.
    for (let radius = 8; radius <= 800; radius += 8) {
        const positionsToTry = Math.max(16, Math.ceil(2 * Math.PI * radius / 12));

        for (let i = 0; i < positionsToTry; i++) {
            const angle = startingAngle + 2 * Math.PI * i / positionsToTry;
            const candidate = L.point(
                origin.x + Math.cos(angle) * radius,
                origin.y + Math.sin(angle) * radius
            );

            if (!isOccupied(candidate)) return candidate;
        }
    }

    // Fallback in exceptionally dense areas.
    return origin;
}

function updateMarkerSpacing() {
    // Deterministic order even if the GeoJSON datasets load separately.
    const entries = [...foodMapMarkers].sort((a, b) =>
        a.originalLatLng.lat - b.originalLatLng.lat ||
        a.originalLatLng.lng - b.originalLatLng.lng ||
        a.iconSize - b.iconSize
    );

    const usedPositions = [];

    entries.forEach((entry, index) => {
        const exactPoint = map.latLngToLayerPoint(entry.originalLatLng);
        const displayedPoint = findAvailableMarkerPosition(
            exactPoint,
            entry.iconSize,
            usedPositions,
            index
        );

        usedPositions.push({ point: displayedPoint, iconSize: entry.iconSize });

        const shiftedDistance = Math.hypot(
            displayedPoint.x - exactPoint.x,
            displayedPoint.y - exactPoint.y
        );

        if (shiftedDistance < 1) {
            entry.marker.setLatLng(entry.originalLatLng);
            if (map.hasLayer(entry.leaderLine)) map.removeLayer(entry.leaderLine);
            if (map.hasLayer(entry.originalDot)) map.removeLayer(entry.originalDot);
        } else {
            const shiftedLatLng = map.layerPointToLatLng(displayedPoint);
            entry.marker.setLatLng(shiftedLatLng);
            entry.leaderLine.setLatLngs([entry.originalLatLng, shiftedLatLng]);

            if (!map.hasLayer(entry.leaderLine)) entry.leaderLine.addTo(map);
            if (!map.hasLayer(entry.originalDot)) entry.originalDot.addTo(map);
        }
    });
}

map.on("zoomend moveend resize", updateMarkerSpacing);

// UW Food Services: building codes displayed in white circles.
function createBuildingCodeMarker(feature, latlng) {
    const buildingCode = feature.properties?.BuildingCode || "?";

    const label = document.createElement("div");
    label.className = "uw-building-circle";
    label.textContent = buildingCode;

    const buildingIcon = L.divIcon({
        html: label,
        className: "uw-building-icon",
        iconSize: [STANDARD_ICON_SIZE, STANDARD_ICON_SIZE],
        iconAnchor: [STANDARD_ICON_SIZE / 2, STANDARD_ICON_SIZE / 2],
        popupAnchor: [0, -STANDARD_ICON_SIZE / 2]
    });

    return L.marker(latlng, { icon: buildingIcon });
}

// Student Society, College and WUSA PNGs in the SAME circular black outline.
// The outer circle (including its border) is exactly 40px or 60px.
function createLogoMarker(filename, latlng, iconSize, fallbackText) {
    const frame = document.createElement("div");
    frame.className = "uw-logo-marker-ring";

    const img = document.createElement("img");
    img.className = "uw-logo-marker-image";
    img.src = `icons/${filename}`;
    img.alt = fallbackText;
    img.draggable = false;

    // Still display an identifiable circle if a PNG is missing.
    const fallback = document.createElement("span");
    fallback.className = "uw-logo-marker-fallback";
    fallback.textContent = fallbackText;
    fallback.hidden = true;
    img.addEventListener("error", () => {
        img.hidden = true;
        fallback.hidden = false;
    });

    frame.append(img, fallback);

    const icon = L.divIcon({
        html: frame,
        className: "uw-logo-marker",
        iconSize: [iconSize, iconSize],
        iconAnchor: [iconSize / 2, iconSize / 2],
        popupAnchor: [0, -iconSize / 2]
    });

    return L.marker(latlng, { icon });
}

// ------------------------------------------------------------
// RESTORE MAP CENTRE AFTER CLOSING A POPUP
// ------------------------------------------------------------
// Disable Leaflet's built-in popup auto-pan in attachFoodPopup(),
// so we can capture the map centre BEFORE any adjustment.
// This moves the map only when a popup would be cut off by the edge.
let activeFoodPopup = null;
let pendingPopupRestore = null;

// The floating WUSA branding panel occupies part of the screen. Its actual
// rectangle is treated as an obstruction, just like the map viewport edges.
// Prefer the smallest possible screen movement that fits the whole popup.
const FOOD_POPUP_PADDING = 14;
const FOOD_BRANDING_GAP = 14;
let popupSizeObserver = null;
let popupRepositionFrame = null;

function requestFoodPopupReposition(popup) {
    if (popupRepositionFrame !== null) {
        cancelAnimationFrame(popupRepositionFrame);
    }
    popupRepositionFrame = requestAnimationFrame(() => {
        popupRepositionFrame = null;
        if (activeFoodPopup?.popup === popup) keepFoodPopupVisible(popup);
    });
}

function rectanglesOverlap(a, b) {
    return a.left < b.right && a.right > b.left &&
        a.top < b.bottom && a.bottom > b.top;
}

function keepFoodPopupVisible(popup) {
    const element = popup.getElement();
    if (!element) return;

    const layout = document.querySelector('.map-layout');
    const branding = document.querySelector('.map-sidebar');
    const mapRect = map.getContainer().getBoundingClientRect();
    const popupRect = element.getBoundingClientRect();

    // Always start by showing the branding. If no placement can fit it and
    // the popup, temporarily hide it until the popup closes (small screens).
    layout?.classList.remove('branding-temporarily-hidden');
    const brandRect = branding ? branding.getBoundingClientRect() : null;

    const limits = {
        left: mapRect.left + FOOD_POPUP_PADDING,
        top: mapRect.top + FOOD_POPUP_PADDING,
        right: mapRect.right - FOOD_POPUP_PADDING,
        bottom: mapRect.bottom - FOOD_POPUP_PADDING
    };
    const popupWidth = popupRect.width;
    const popupHeight = popupRect.height;
    const clamp = (value, minimum, maximum) =>
        Math.max(minimum, Math.min(maximum, value));

    // Candidate positions are top-left coordinates in screen pixels.
    const preferredX = popupRect.left;
    const preferredY = popupRect.top;
    const maxX = limits.right - popupWidth;
    const maxY = limits.bottom - popupHeight;
    const clampedX = clamp(preferredX, limits.left, maxX);
    const clampedY = clamp(preferredY, limits.top, maxY);

    function isValid(x, y, avoidBranding) {
        const epsilon = 1;
        if (x < limits.left - epsilon || y < limits.top - epsilon ||
            x + popupWidth > limits.right + epsilon ||
            y + popupHeight > limits.bottom + epsilon) return false;
        if (!avoidBranding || !brandRect) return true;
        const protectedBrand = {
            left: brandRect.left - FOOD_BRANDING_GAP,
            right: brandRect.right + FOOD_BRANDING_GAP,
            top: brandRect.top - FOOD_BRANDING_GAP,
            bottom: brandRect.bottom + FOOD_BRANDING_GAP
        };
        return !rectanglesOverlap(
            {left:x, right:x+popupWidth, top:y, bottom:y+popupHeight},
            protectedBrand
        );
    }

    const candidates = [[clampedX, clampedY]];
    if (brandRect) {
        // Place popup to the right, left, below, or above the title box.
        candidates.push(
            [brandRect.right + FOOD_BRANDING_GAP, clampedY],
            [brandRect.left - FOOD_BRANDING_GAP - popupWidth, clampedY],
            [clampedX, brandRect.bottom + FOOD_BRANDING_GAP],
            [clampedX, brandRect.top - FOOD_BRANDING_GAP - popupHeight]
        );
    }

    const possible = candidates.filter(([x,y]) => isValid(x,y,true));
    let target;
    if (possible.length) {
        target = possible.reduce((best, current) => {
            const score = p => (p[0]-preferredX)**2 + (p[1]-preferredY)**2;
            return score(current) < score(best) ? current : best;
        });
    } else {
        // On narrow/mobile screens the branding and popup may physically
        // be too wide to coexist. Hide only the branding while the popup is up.
        layout?.classList.add('branding-temporarily-hidden');
        target = [clampedX, clampedY];
    }

    // Leaflet panBy moves map features in the opposite direction to the pan.
    // Save/restore centre is handled by popupopen and popupclose below.
    const deltaX = popupRect.left - target[0];
    const deltaY = popupRect.top - target[1];
    if (Math.abs(deltaX) > 1 || Math.abs(deltaY) > 1) {
        map.panBy([deltaX, deltaY], {animate:true, duration:0.25});
    }
}

map.on("popupopen", event => {
    // If another marker was just selected, continue using the centre
    // from before the first popup rather than the temporarily panned view.
    const originalCenter = pendingPopupRestore
        ? pendingPopupRestore.center
        : map.getCenter();

    pendingPopupRestore = null;
    const state = { popup: event.popup, center: originalCenter };
    activeFoodPopup = state;

    requestFoodPopupReposition(event.popup);

    // The popup height may change when the CSV finishes loading, tabs change,
    // or a WUSA store is selected. Recheck its placement after those changes.
    if (popupSizeObserver) popupSizeObserver.disconnect();
    if (typeof ResizeObserver !== "undefined") {
        popupSizeObserver = new ResizeObserver(() => {
            if (activeFoodPopup === state) requestFoodPopupReposition(event.popup);
        });
        const popupElement = event.popup.getElement();
        if (popupElement) popupSizeObserver.observe(popupElement);
    }
});

map.on("popupclose", event => {
    if (!activeFoodPopup || activeFoodPopup.popup !== event.popup) {
        return;
    }

    if (popupSizeObserver) {
        popupSizeObserver.disconnect();
        popupSizeObserver = null;
    }
    if (popupRepositionFrame !== null) {
        cancelAnimationFrame(popupRepositionFrame);
        popupRepositionFrame = null;
    }
    document.querySelector('.map-layout')?.classList.remove('branding-temporarily-hidden');

    const restore = { center: activeFoodPopup.center };
    activeFoodPopup = null;
    pendingPopupRestore = restore;

    // Waiting a frame avoids jumping when the user clicks directly
    // from one food-location popup to a different food-location popup.
    requestAnimationFrame(() => {
        if (pendingPopupRestore !== restore || activeFoodPopup) return;
        pendingPopupRestore = null;

        // Restore the map's position; preserve the user's zoom level.
        if (!map.getCenter().equals(restore.center)) {
            map.panTo(restore.center, {
                animate: true,
                duration: 0.25
            });
        }
    });
});

// Keep the same clickable, three-tab popup on every marker.
function attachFoodPopup(feature, layer, locationType, iconSize = STANDARD_ICON_SIZE) {
    const popup = createFoodPopup(feature.properties || {}, locationType);
    layer.bindPopup(popup, {
        className: "food-location-popup",
        minWidth: 260,
        maxWidth: 380,
        // Custom auto-pan below saves/restores the original map centre.
        autoPan: false
    });
    registerFoodMapMarker(layer, iconSize, feature.properties || {}, locationType);
}

// ------------------------------------------------------------
// UW FOOD SERVICES LOCATIONS
// ------------------------------------------------------------
async function loadFoodServiceLocations() {
    try {
        const response = await fetch("geojson-data/FoodServices_Locations.geojson");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const geojson = await response.json();

        const layer = L.geoJSON(geojson, {
            pointToLayer: createBuildingCodeMarker,
            onEachFeature: (feature, marker) => {
                attachFoodPopup(feature, marker, "foodServices");
            }
        }).addTo(map);

        updateMarkerSpacing();
        console.log(`Loaded ${layer.getLayers().length} UW Food Services location(s).`);
    } catch (error) {
        console.error("Failed to load UW Food Services locations:", error);
    }
}

// ------------------------------------------------------------
// STUDENT SOCIETY LOCATIONS
// ------------------------------------------------------------
async function loadStudentSocietyLocations() {
    try {
        const response = await fetch("geojson-data/StudentSocieties_Locations.geojson");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const geojson = await response.json();

        const layer = L.geoJSON(geojson, {
            // WUSA uses the separate WUSA_Location.geojson file.
            filter: feature => feature.properties?.StudentSocietyCode !== "WUSA",

            pointToLayer: (feature, latlng) => {
                const code = String(feature.properties?.StudentSocietyCode || "");
                // Codes are filenames; accept only safe filename characters.
                const filename = /^[a-zA-Z0-9_-]+$/.test(code)
                    ? `${code}.png`
                    : "missing-icon.png";
                return createLogoMarker(filename, latlng, STANDARD_ICON_SIZE, code || "?");
            },

            onEachFeature: (feature, marker) => {
                attachFoodPopup(feature, marker, "studentSociety");
            }
        }).addTo(map);

        updateMarkerSpacing();
        console.log(`Loaded ${layer.getLayers().length} Student Society location(s).`);
    } catch (error) {
        console.error("Failed to load Student Society locations:", error);
    }
}

// ------------------------------------------------------------
// COLLEGE FOOD LOCATIONS
// ------------------------------------------------------------
async function loadCollegeLocations() {
    try {
        const response = await fetch("geojson-data/Colleges_Locations.geojson");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const geojson = await response.json();

        const layer = L.geoJSON(geojson, {
            // College logos from CollegeCode, e.g. UTD.png and SJ1.png.
            // They use the same black circle border as every other marker.
            pointToLayer: (feature, latlng) => {
                const code = String(feature.properties?.CollegeCode || "");
                const filename = /^[a-zA-Z0-9_-]+$/.test(code)
                    ? `${code}.png`
                    : "missing-icon.png";
                return createLogoMarker(filename, latlng, STANDARD_ICON_SIZE, code || "?");
            },
            onEachFeature: (feature, marker) => {
                attachFoodPopup(feature, marker, "college");
            }
        }).addTo(map);

        updateMarkerSpacing();
        console.log(`Loaded ${layer.getLayers().length} college location(s).`);
    } catch (error) {
        console.error("Failed to load college locations:", error);
    }
}

// ------------------------------------------------------------
// WUSA LOCATION — 60 x 60 PIXEL LOGO WITH BLACK BORDER
// ------------------------------------------------------------
async function loadWusaLocation() {
    try {
        // Singular "Location" is intentional.
        const response = await fetch("geojson-data/WUSA_Location.geojson");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const geojson = await response.json();

        const layer = L.geoJSON(geojson, {
            pointToLayer: (feature, latlng) =>
                createLogoMarker("WUSA.png", latlng, WUSA_ICON_SIZE, "WUSA"),
            onEachFeature: (feature, marker) => {
                attachFoodPopup(feature, marker, "wusa", WUSA_ICON_SIZE);
            }
        }).addTo(map);

        updateMarkerSpacing();
        console.log(`Loaded ${layer.getLayers().length} WUSA location(s).`);
    } catch (error) {
        console.error("Failed to load WUSA location:", error);
    }
}

// Load all four datasets.
loadFoodServiceLocations();
loadStudentSocietyLocations();
loadCollegeLocations();
loadWusaLocation();
