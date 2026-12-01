// MAP STARTING POSITION, ZOOM, AND MOVEMENT RESTRICTIONS
const Campus_Centerpoint = [43.471651, -80.545690];
const START_ZOOM = 15.5;
const CAMPUS_BOUNDS = L.latLngBounds([43.4570, -80.5659], [43.4890, -80.5219]);
const map = L.map("map", {
    zoomSnap: 0.25, zoomDelta: 0.25,
    minZoom: START_ZOOM, maxZoom: 19,
    maxBounds: CAMPUS_BOUNDS, maxBoundsViscosity: 1.0,
    dragging: false, keyboard: false
}).setView(Campus_Centerpoint, START_ZOOM);
map.zoomControl.setPosition("topright");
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

// OPENSTREETMAP HUMANITARIAN BASEMAP
L.tileLayer("https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png", {
    maxZoom: 19, subdomains: "abc",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, Tiles style by <a href="https://www.hotosm.org/">Humanitarian OpenStreetMap Team</a>, hosted by <a href="https://openstreetmap.fr/">OpenStreetMap France</a>'
}).addTo(map);
L.control.scale().addTo(map);

// ICON SIZES AND AUTOMATIC MARKER SPACING
const STANDARD_ICON_SIZE = 35;
const WUSA_ICON_SIZE = 60;
const MARKER_GAP_PX = 8;
const foodMapMarkers = [];
function registerFoodMapMarker(marker, iconSize = STANDARD_ICON_SIZE) {
    const originalLatLng = marker.getLatLng();
    const leaderLine = L.polyline([], {
        color: "#555555", weight: 1.5, opacity: 0.7,
        dashArray: "3 4", interactive: false
    });
    const originalDot = L.circleMarker(originalLatLng, {
        radius: 2.5, color: "#555555", weight: 1,
        fillColor: "#ffffff", fillOpacity: 1, interactive: false
    });
    foodMapMarkers.push({ marker, iconSize, originalLatLng, leaderLine, originalDot });
}
function markersWouldOverlap(candidate, candidateSize, used) {
    const requiredSeparation = (candidateSize + used.iconSize) / 2 + MARKER_GAP_PX;
    return Math.abs(candidate.x - used.point.x) < requiredSeparation &&
           Math.abs(candidate.y - used.point.y) < requiredSeparation;
}
function findAvailableMarkerPosition(origin, iconSize, usedPositions, markerIndex) {
    const isOccupied = point => usedPositions.some(used => markersWouldOverlap(point, iconSize, used));
    if (!isOccupied(origin)) return origin;
    const startingAngle = markerIndex * 2.399963229728653;
    for (let radius = 8; radius <= 800; radius += 8) {
        const positionsToTry = Math.max(16, Math.ceil(2 * Math.PI * radius / 12));
        for (let i = 0; i < positionsToTry; i++) {
            const angle = startingAngle + 2 * Math.PI * i / positionsToTry;
            const candidate = L.point(origin.x + Math.cos(angle) * radius, origin.y + Math.sin(angle) * radius);
            if (!isOccupied(candidate)) return candidate;
        }
    }
    return origin;
}
function updateMarkerSpacing() {
    const entries = [...foodMapMarkers].sort((a,b) =>
        a.originalLatLng.lat - b.originalLatLng.lat ||
        a.originalLatLng.lng - b.originalLatLng.lng || a.iconSize - b.iconSize);
    const usedPositions = [];
    entries.forEach((entry, index) => {
        const exactPoint = map.latLngToLayerPoint(entry.originalLatLng);
        const displayedPoint = findAvailableMarkerPosition(exactPoint, entry.iconSize, usedPositions, index);
        usedPositions.push({ point: displayedPoint, iconSize: entry.iconSize });
        const shiftedDistance = Math.hypot(displayedPoint.x - exactPoint.x, displayedPoint.y - exactPoint.y);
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

// BUILDING CODE MARKERS
function createBuildingCodeMarker(feature, latlng) {
    const buildingCode = feature.properties?.BuildingCode || "?";
    const label = document.createElement("div");
    label.className = "uw-building-circle";
    label.textContent = buildingCode;
    if (String(buildingCode).length >= 4) label.style.fontSize = "9px";
    const buildingIcon = L.divIcon({
        html: label, className: "uw-building-icon",
        iconSize: [STANDARD_ICON_SIZE, STANDARD_ICON_SIZE],
        iconAnchor: [STANDARD_ICON_SIZE / 2, STANDARD_ICON_SIZE / 2],
        popupAnchor: [0, -STANDARD_ICON_SIZE / 2]
    });
    return L.marker(latlng, { icon: buildingIcon });
}

// SHARED LOGO MARKER: Student Societies, Colleges and WUSA
function createLogoIcon(code, iconSize = STANDARD_ICON_SIZE) {
    return L.icon({
        iconUrl: `icons/${code}.png`, className: "food-logo-circle",
        iconSize: [iconSize, iconSize],
        iconAnchor: [iconSize / 2, iconSize / 2],
        popupAnchor: [0, -iconSize / 2]
    });
}

// RESTORE MAP CENTRE AFTER CLOSING A POPUP
let activeFoodPopup = null;
let pendingPopupRestore = null;
function keepFoodPopupVisible(popup) {
    const element = popup.getElement();
    if (!element) return;
    const mapRect = map.getContainer().getBoundingClientRect();
    const popupRect = element.getBoundingClientRect();
    const padding = 16;
    let shiftX = 0, shiftY = 0;
    const leftLimit = mapRect.left + padding;
    const rightLimit = mapRect.right - padding;
    const topLimit = mapRect.top + padding;
    const bottomLimit = mapRect.bottom - padding;
    if (popupRect.right > rightLimit) shiftX = popupRect.right - rightLimit;
    else if (popupRect.left < leftLimit) shiftX = popupRect.left - leftLimit;
    if (popupRect.top < topLimit) shiftY = popupRect.top - topLimit;
    else if (popupRect.bottom > bottomLimit) shiftY = popupRect.bottom - bottomLimit;
    if (shiftX !== 0 || shiftY !== 0) {
        map.panBy([shiftX, shiftY], { animate: true, duration: 0.25 });
    }
}
map.on("popupopen", event => {
    const originalCenter = pendingPopupRestore ? pendingPopupRestore.center : map.getCenter();
    pendingPopupRestore = null;
    const state = { popup: event.popup, center: originalCenter };
    activeFoodPopup = state;
    requestAnimationFrame(() => {
        if (activeFoodPopup !== state) return;
        keepFoodPopupVisible(event.popup);
    });
});
map.on("popupclose", event => {
    if (!activeFoodPopup || activeFoodPopup.popup !== event.popup) return;
    const restore = { center: activeFoodPopup.center };
    activeFoodPopup = null;
    pendingPopupRestore = restore;
    requestAnimationFrame(() => {
        if (pendingPopupRestore !== restore || activeFoodPopup) return;
        pendingPopupRestore = null;
        if (!map.getCenter().equals(restore.center)) {
            map.panTo(restore.center, { animate: true, duration: 0.25 });
        }
    });
});

// ATTACH FOOD LOCATION POPUPS
function attachFoodPopup(feature, layer, locationType, iconSize = STANDARD_ICON_SIZE) {
    const popup = createFoodPopup(feature.properties || {}, locationType);
    layer.bindPopup(popup, {
        className: "food-location-popup", minWidth: 260, maxWidth: 380, autoPan: false
    });
    registerFoodMapMarker(layer, iconSize);
}

// UW FOOD SERVICES LOCATIONS
async function loadFoodServiceLocations() {
    try {
        const response = await fetch("geojson-data/FoodServices_Locations.geojson");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const geojson = await response.json();
        const layer = L.geoJSON(geojson, {
            pointToLayer: createBuildingCodeMarker,
            onEachFeature: (feature, marker) => attachFoodPopup(feature, marker, "foodServices")
        }).addTo(map);
        updateMarkerSpacing();
        console.log(`Loaded ${layer.getLayers().length} UW Food Services location(s).`);
    } catch (error) {
        console.error("Failed to load UW Food Services locations:", error);
    }
}

// STUDENT SOCIETY LOCATIONS
async function loadStudentSocietyLocations() {
    try {
        const response = await fetch("geojson-data/StudentSocieties_Locations.geojson");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const geojson = await response.json();
        const availableIcons = ["AHSUM", "ASU", "ESS", "EngSoc", "GSA", "MathSoc", "SciSoc"];
        const layer = L.geoJSON(geojson, {
            filter: feature => feature.properties?.StudentSocietyCode !== "WUSA",
            pointToLayer: (feature, latlng) => {
                const code = feature.properties?.StudentSocietyCode;
                if (!availableIcons.includes(code)) return createBuildingCodeMarker(feature, latlng);
                return L.marker(latlng, { icon: createLogoIcon(code) });
            },
            onEachFeature: (feature, marker) => attachFoodPopup(feature, marker, "studentSociety")
        }).addTo(map);
        updateMarkerSpacing();
        console.log(`Loaded ${layer.getLayers().length} Student Society location(s).`);
    } catch (error) {
        console.error("Failed to load Student Society locations:", error);
    }
}

// COLLEGE FOOD LOCATIONS
async function loadCollegeLocations() {
    try {
        const response = await fetch("geojson-data/Colleges_Locations.geojson");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const geojson = await response.json();
        const availableIcons = ["UTD", "SJ1"];
        const layer = L.geoJSON(geojson, {
            pointToLayer: (feature, latlng) => {
                const code = feature.properties?.CollegeCode;
                if (!availableIcons.includes(code)) return createBuildingCodeMarker(feature, latlng);
                return L.marker(latlng, { icon: createLogoIcon(code) });
            },
            onEachFeature: (feature, marker) => attachFoodPopup(feature, marker, "college")
        }).addTo(map);
        updateMarkerSpacing();
        console.log(`Loaded ${layer.getLayers().length} college location(s).`);
    } catch (error) {
        console.error("Failed to load college locations:", error);
    }
}

// WUSA LOCATION — 60 x 60 PIXELS
async function loadWusaLocation() {
    try {
        const response = await fetch("geojson-data/WUSA_Location.geojson");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const geojson = await response.json();
        const wusaIcon = createLogoIcon("WUSA", WUSA_ICON_SIZE);
        const layer = L.geoJSON(geojson, {
            pointToLayer: (feature, latlng) => L.marker(latlng, { icon: wusaIcon }),
            onEachFeature: (feature, marker) => attachFoodPopup(feature, marker, "wusa", WUSA_ICON_SIZE)
        }).addTo(map);
        updateMarkerSpacing();
        console.log(`Loaded ${layer.getLayers().length} WUSA location(s).`);
    } catch (error) {
        console.error("Failed to load WUSA location:", error);
    }
}

// LOAD ALL FOUR DATASETS
loadFoodServiceLocations();
loadStudentSocietyLocations();
loadCollegeLocations();
loadWusaLocation();
