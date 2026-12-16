/**
 * UW FOOD MAP — POPUP UI + MASTER FOOD LIST INTEGRATION
 *
 * Drop-in replacement for popup.js; used by the existing basemap.js:
 *   createFoodPopup(feature.properties || {}, locationType)
 *
 * Expected file (exported as CSV from Excel's "Master Food List" worksheet):
 *   excel-data/Master Food List.csv
 *
 * Expected columns (header may be on row 4):
 *   Vendor | Listing Type | Food Group | Item Name | Cost |
 *   ItemCode | BuildingCode | Store
 *
 * No example prices. CSV is loaded once; all marker popups share the data.
 * Real prices are displayed only when the CSV exists and parses correctly.
 */

const MASTER_FOOD_LIST_URL = "excel-data/Master Food List.csv";
const WUSA_POPUP_STORES = [
    { name: "Flock Stop", image: "Flock Stop.png" },
    { name: "The Bomber", image: "The Bomber.png" },
    { name: "Chaska", image: "Chaska.png" },
    { name: "Smarty Pants", image: "Smarty Pants.png" }
];
const FOOD_GROUP_ORDER = ["Hot Meals", "Cold Meals", "Snacks", "Drinks"];
let popupSequence = 0;

// Keep CSV status separate from the popup DOM, and fetch it only once.
const foodDataState = { status: "loading", rows: [], error: "" };
const foodDataReady = loadMasterFoodList();

function normalizeFoodText(value) {
    return String(value ?? "")
        .normalize("NFKC")
        .replace(/[\u200B-\u200D\uFEFF]/g, "")
        .replace(/[\u2018\u2019]/g, "'")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "");
}

function normalizeCode(value) {
    // ItemCode is a logical identifier, NOT an item name.
    return String(value ?? "")
        .normalize("NFKC")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "");
}

function itemCodes(value) {
    // The Excel comparison script allows slash-separated alternative codes.
    return [...new Set(
        String(value ?? "")
            .split(/[\/;|\n]+/)
            .map(normalizeCode)
            .filter(Boolean)
    )];
}

function parseFoodPrice(value) {
    let text = String(value ?? "").trim();
    if (!text) return null;
    const negative = /^\(.*\)$/.test(text);
    text = text.replace(/[$,\s]/g, "").replace(/^\((.*)\)$/, "$1");
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(text)) return null;
    const number = Number(text) * (negative ? -1 : 1);
    return Number.isFinite(number) && number >= 0 ? number : null;
}

function formatFoodPrice(number) {
    return new Intl.NumberFormat("en-CA", {
        style: "currency", currency: "CAD"
    }).format(number);
}

/** Parse standard comma-separated CSV, including quoted fields and newlines. */
function parseFoodCSV(text) {
    text = String(text).replace(/^\uFEFF/, "");
    const records = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '"') {
            if (quoted && text[i + 1] === '"') {
                cell += '"';
                i++;
            } else {
                quoted = !quoted;
            }
        } else if (!quoted && ch === ",") {
            row.push(cell);
            cell = "";
        } else if (!quoted && (ch === "\n" || ch === "\r")) {
            if (ch === "\r" && text[i + 1] === "\n") i++;
            row.push(cell);
            if (row.some(value => value.trim() !== "")) records.push(row);
            row = [];
            cell = "";
        } else {
            cell += ch;
        }
    }
    if (quoted) throw new Error("CSV has an unclosed quotation mark.");
    row.push(cell);
    if (row.some(value => value.trim() !== "")) records.push(row);
    return records;
}

function parseMasterFoodList(csvText) {
    const grid = parseFoodCSV(csvText);
    const required = [
        "Vendor", "Listing Type", "Food Group", "Item Name", "Cost",
        "ItemCode", "BuildingCode", "Store"
    ];

    // Excel sheet has its header on row 4. A CSV can include or omit blank rows.
    const headerIndex = grid.findIndex(row => {
        const headers = new Set(row.map(normalizeFoodText));
        return required.every(name => headers.has(normalizeFoodText(name)));
    });
    if (headerIndex < 0) {
        throw new Error("Could not find the eight Master Food List column headers.");
    }
    const header = grid[headerIndex].map(normalizeFoodText);
    const columns = Object.fromEntries(
        required.map(name => [name, header.indexOf(normalizeFoodText(name))])
    );

    const output = [];
    const seen = new Set();
    for (const row of grid.slice(headerIndex + 1)) {
        const get = column => String(row[columns[column]] ?? "").trim();
        const vendor = get("Vendor");
        const itemName = get("Item Name");
        const cost = parseFoodPrice(get("Cost"));
        if (!vendor || !itemName || cost === null) continue;

        const entry = {
            vendor,
            listingType: get("Listing Type"),
            group: get("Food Group") || "Other",
            name: itemName,
            cost,
            code: get("ItemCode"),
            codes: itemCodes(get("ItemCode")),
            building: get("BuildingCode"),
            store: get("Store")
        };
        // Deduplicate identical CSV rows; different stores are preserved.
        const key = JSON.stringify([
            normalizeFoodText(entry.vendor), normalizeFoodText(entry.store),
            normalizeFoodText(entry.building), normalizeFoodText(entry.name),
            entry.code, entry.group, entry.cost, entry.listingType
        ]);
        if (seen.has(key)) continue;
        seen.add(key);
        output.push(entry);
    }
    return output;
}

async function loadMasterFoodList() {
    try {
        const response = await fetch(MASTER_FOOD_LIST_URL, { cache: "no-cache" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const text = await response.text();
        const rows = parseMasterFoodList(text);
        if (!rows.length) throw new Error("The CSV contains no usable food prices.");
        foodDataState.rows = rows;
        foodDataState.status = "ready";
        console.log(`Master Food List: loaded ${rows.length} food entries.`);
    } catch (error) {
        foodDataState.status = "error";
        foodDataState.error = error instanceof Error ? error.message : String(error);
        console.warn("Master Food List could not be loaded:", foodDataState.error);
    }
    return foodDataState;
}

function foodElement(tag, className = "", content) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (content !== undefined) el.textContent = String(content);
    return el;
}

function displayFoodMessage(container, text, isError = false) {
    container.replaceChildren(foodElement(
        "p", isError ? "food-popup-message food-popup-message--error" : "food-popup-message", text
    ));
}

function dataUnavailableMessage() {
    if (foodDataState.status === "loading") return "Loading food prices…";
    if (foodDataState.error.includes("404")) {
        return "Food prices are coming soon. Upload excel-data/Master Food List.csv to enable this section.";
    }
    return "Food-price data is currently unavailable. Please check Master Food List.csv.";
}

function matchesVendor(row, locationType) {
    const vendor = normalizeFoodText(row.vendor);
    if (locationType === "foodServices") {
        return vendor === "uwfoodservices" || vendor === "chains" ||
            vendor === "chain" || vendor === "uwfoodserviceschains";
    }
    if (locationType === "studentSociety") return vendor === "studentsocieties";
    if (locationType === "college") return vendor === "colleges" || vendor === "college";
    if (locationType === "wusa") return vendor === "wusa";
    return false;
}

function findFoodLocationRows(properties, locationType) {
    const building = normalizeFoodText(properties.BuildingCode || "");
    const candidates = foodDataState.rows.filter(row =>
        matchesVendor(row, locationType) &&
        building && normalizeFoodText(row.building) === building
    );

    // UW Food Services: a building can contain multiple stores; keep all.
    if (locationType === "foodServices") return candidates;

    // Student Societies and Colleges: prefer the named store. Don't merge
    // unrelated stores occupying the same building.
    const aliases = locationType === "studentSociety"
        ? [properties.CnDName, properties.StudentSocietyName,
            properties.StudentSociety, properties.StudentSocietyCode]
        : [properties.StoreName, properties.CollegeName, properties.CollegeCode];
    const keys = new Set(aliases.map(normalizeFoodText).filter(Boolean));
    const exact = candidates.filter(row => keys.has(normalizeFoodText(row.store)));
    if (exact.length) return exact;

    // Safe fallback: a single unique vendor store at this building.
    const stores = new Set(candidates.map(row => normalizeFoodText(row.store)));
    return stores.size === 1 ? candidates : [];
}

function findWusaStoreRows(storeName) {
    return foodDataState.rows.filter(row =>
        matchesVendor(row, "wusa") &&
        normalizeFoodText(row.building) === "slc" &&
        normalizeFoodText(row.store) === normalizeFoodText(storeName)
    );
}

function foodGroupRank(group) {
    const index = FOOD_GROUP_ORDER.findIndex(value =>
        normalizeFoodText(value) === normalizeFoodText(group)
    );
    return index < 0 ? FOOD_GROUP_ORDER.length : index;
}

function groupedBy(items, field) {
    const groups = new Map();
    for (const item of items) {
        const key = item[field] || "Other";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
    }
    return groups;
}

/** Display a simple, always-visible header for each Food Group. */
function addFoodGroups(container, items, rowCreator) {
    const groups = [...groupedBy(items, "group")].sort((a, b) =>
        foodGroupRank(a[0]) - foodGroupRank(b[0]) || a[0].localeCompare(b[0])
    );
    for (const [name, rows] of groups) {
        const section = foodElement("section", "food-popup-group");
        section.appendChild(foodElement("h4", "food-popup-group-label", name));
        const contents = foodElement("div", "food-popup-group-rows");
        for (const item of [...rows].sort((a, b) => a.name.localeCompare(b.name))) {
            contents.appendChild(rowCreator(item));
        }
        section.appendChild(contents);
        container.appendChild(section);
    }
}

function foodPriceRow(item) {
    const line = foodElement("div", "food-popup-price-row");
    const left = foodElement("div", "food-popup-price-name");
    left.appendChild(foodElement("span", "food-popup-item", item.name));
    if (normalizeFoodText(item.listingType) === "chain") {
        left.appendChild(foodElement("span", "food-popup-listing-type", "Chain"));
    }
    line.append(left, foodElement("span", "food-popup-price", formatFoodPrice(item.cost)));
    return line;
}

function renderFoodPriceList(container, items, options = {}) {
    container.replaceChildren();
    if (foodDataState.status !== "ready") {
        displayFoodMessage(container, dataUnavailableMessage(), foodDataState.status === "error");
        return;
    }
    if (!items.length) {
        displayFoodMessage(container, "No food prices are listed for this location yet.");
        return;
    }

    const storeGroups = groupedBy(items, "store");
    // For UW Food Services, display each store within the building separately.
    const showStoreName = options.alwaysShowStore || storeGroups.size > 1;
    for (const [storeName, rows] of [...storeGroups].sort((a,b) => a[0].localeCompare(b[0]))) {
        const section = foodElement("div", "food-popup-store-section");
        if (showStoreName) section.appendChild(
            foodElement("h3", "food-popup-store", storeName || "Food location")
        );
        addFoodGroups(section, rows, foodPriceRow);
        container.appendChild(section);
    }
    container.appendChild(foodElement(
        "p", "food-popup-note", "Prices from Master Food List.csv. Verify current prices with the vendor."
    ));
}

// Build a lookup of the lowest WUSA offer for each ItemCode.
function getLowestWusaPrices() {
    const lookup = new Map();
    for (const row of foodDataState.rows) {
        if (!matchesVendor(row, "wusa")) continue;
        for (const code of row.codes) {
            const existing = lookup.get(code);
            if (!existing || row.cost < existing.cost) lookup.set(code, row);
        }
    }
    return lookup;
}

function makePriceComparisons(items) {
    const wusaByCode = getLowestWusaPrices();
    const matches = [];
    for (const item of items) {
        if (!item.codes.length) continue;
        let wusa = null;
        for (const code of item.codes) {
            const offer = wusaByCode.get(code);
            if (offer && (!wusa || offer.cost < wusa.cost)) wusa = offer;
        }
        if (!wusa) continue;
        const difference = item.cost === 0 ? null :
            (wusa.cost - item.cost) / item.cost * 100;
        matches.push({ ...item, vendorOffer: item, wusaOffer: wusa, difference });
    }
    return matches;
}

function foodComparisonRow(entry) {
    const row = foodElement("div", "food-compare-row");
    row.appendChild(foodElement("div", "food-compare-item", entry.vendorOffer.name));
    const detail = `${entry.vendorOffer.store || "This location"}` +
        (normalizeFoodText(entry.wusaOffer.name) !== normalizeFoodText(entry.vendorOffer.name)
            ? ` · WUSA equivalent: ${entry.wusaOffer.name}` : "") +
        ` · WUSA at ${entry.wusaOffer.store || "SLC"}`;
    row.appendChild(foodElement("div", "food-compare-context", detail));

    const columns = foodElement("div", "food-compare-columns");
    const wusaCol = foodElement("div", "food-compare-column");
    wusaCol.append(
        foodElement("span", "food-compare-label", "WUSA Price"),
        foodElement("strong", "food-compare-value", formatFoodPrice(entry.wusaOffer.cost))
    );
    const vendorCol = foodElement("div", "food-compare-column");
    vendorCol.append(
        foodElement("span", "food-compare-label", "Vendor Price"),
        foodElement("strong", "food-compare-value", formatFoodPrice(entry.vendorOffer.cost))
    );
    const differenceCol = foodElement("div", "food-compare-column food-compare-column--difference");
    differenceCol.appendChild(foodElement("span", "food-compare-label", "Price Difference"));

    let percentText = "N/A";
    let label = "Cannot compare";
    let className = "food-compare-neutral";
    if (entry.difference !== null) {
        percentText = `${Math.abs(entry.difference).toFixed(1)}%`;
        if (Math.abs(entry.difference) < 0.00001) {
            label = "Same Price";
        } else if (entry.difference < 0) {
            label = "WUSA is Cheaper";
            className = "food-compare-cheaper";
        } else {
            label = "WUSA is More Expensive";
            className = "food-compare-expensive";
        }
    } else if (entry.vendorOffer.cost === 0 && entry.wusaOffer.cost === 0) {
        percentText = "0.0%";
        label = "Same Price";
    }
    differenceCol.append(
        foodElement("strong", `food-compare-percent ${className}`, percentText),
        foodElement("span", `food-compare-status ${className}`, label)
    );
    columns.append(wusaCol, vendorCol, differenceCol);
    row.appendChild(columns);
    return row;
}

function renderFoodComparison(container, items, locationType) {
    container.replaceChildren();
    if (foodDataState.status !== "ready") {
        displayFoodMessage(container, dataUnavailableMessage(), foodDataState.status === "error");
        return;
    }
    const comparisons = makePriceComparisons(items);
    if (!comparisons.length) {
        displayFoodMessage(container, "No matching WUSA ItemCodes found for this location yet.");
        return;
    }
    const label = locationType === "foodServices" ? "UW Food Services" :
        locationType === "studentSociety" ? "Student Societies" : "Colleges";
    container.append(
        foodElement("h3", "food-compare-heading", `WUSA vs. ${label}`),
        foodElement("p", "food-compare-intro", "Matched by ItemCode. The lowest matching WUSA price is used.")
    );
    addFoodGroups(container, comparisons, foodComparisonRow);
    container.appendChild(foodElement("p", "food-popup-note",
        "Price Difference measures WUSA relative to the other vendor's price."
    ));
}

function createFoodTabs(root, entries, prefix) {
    const tabs = foodElement("div", "food-popup-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Food location details");
    const sections = foodElement("div", "food-popup-sections");
    const buttons = {};
    const panels = {};
    const uniqueId = ++popupSequence;

    entries.forEach((entry, i) => {
        const button = foodElement("button", "food-popup-tab", entry.label);
        button.type = "button";
        button.id = `${prefix}-${uniqueId}-${entry.key}-tab`;
        button.setAttribute("role", "tab");
        button.setAttribute("aria-controls", `${prefix}-${uniqueId}-${entry.key}-panel`);
        if (entry.key === "hours") button.classList.add("food-popup-tab-hours");
        const panel = foodElement("section", "food-popup-panel");
        panel.id = `${prefix}-${uniqueId}-${entry.key}-panel`;
        panel.setAttribute("role", "tabpanel");
        panel.setAttribute("aria-labelledby", button.id);
        tabs.appendChild(button);
        sections.appendChild(panel);
        buttons[entry.key] = button;
        panels[entry.key] = panel;
    });
    function selectTab(key) {
        entries.forEach(entry => {
            const active = entry.key === key;
            buttons[entry.key].classList.toggle("is-active", active);
            buttons[entry.key].setAttribute("aria-selected", String(active));
            buttons[entry.key].tabIndex = active ? 0 : -1;
            panels[entry.key].hidden = !active;
        });
    }
    entries.forEach((entry, i) => {
        buttons[entry.key].addEventListener("click", event => {
            event.stopPropagation();
            selectTab(entry.key);
        });
        buttons[entry.key].addEventListener("keydown", event => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const next = entries[(i + (event.key === "ArrowRight" ? 1 : -1) + entries.length) % entries.length];
            selectTab(next.key);
            buttons[next.key].focus();
        });
    });
    root.append(tabs, sections);
    selectTab("prices");
    return { buttons, panels, selectTab };
}

/** Called by the existing basemap.js for all four map categories. */
function createFoodPopup(properties, locationType) {
    if (locationType === "wusa") return createWusaPopup(properties);

    const building = properties.BuildingName || "Unknown building";
    const code = properties.BuildingCode || "";
    const fullBuilding = code ? `${building} (${code})` : building;
    let title = building;
    let subtitle = [code, "UW Food Services"].filter(Boolean).join(" · ");
    if (locationType === "studentSociety") {
        title = properties.CnDName || "Student Society Food Location";
        subtitle = [properties.StudentSocietyName || properties.StudentSociety || "Student Society", fullBuilding].join(" · ");
    } else if (locationType === "college") {
        title = properties.CollegeName || building;
        subtitle = [code, "College Food Location"].filter(Boolean).join(" · ");
    }

    const root = foodElement("div", "food-popup");
    const header = foodElement("div", "food-popup-header");
    header.append(
        foodElement("h2", "food-popup-title", title),
        foodElement("p", "food-popup-subtitle", subtitle)
    );
    root.appendChild(header);
    const tabs = createFoodTabs(root, [
        { key: "prices", label: "Price List" },
        { key: "comparison", label: "Price Comparison" },
        { key: "hours", label: "Hours" }
    ], "food-popup");
    displayFoodMessage(tabs.panels.prices, "Loading food prices…");
    displayFoodMessage(tabs.panels.comparison, "Loading comparisons…");
    window.FoodHours.render(tabs.panels.hours, properties, locationType);

    function update() {
        const rows = foodDataState.status === "ready"
            ? findFoodLocationRows(properties, locationType) : [];
        renderFoodPriceList(tabs.panels.prices, rows, { alwaysShowStore: true });
        renderFoodComparison(tabs.panels.comparison, rows, locationType);
    }
    // Update this popup once the shared CSV finishes loading.
    // The same element is reused whenever its map marker opens.
    foodDataReady.then(update);
    root.addEventListener("click", event => event.stopPropagation());
    return root;
}

/** WUSA only: store-logo menu, individual store prices, and empty Hours tab. */
function createWusaPopup(properties) {
    const root = foodElement("div", "food-popup food-popup--wusa");
    const building = properties.BuildingName || "Student Life Centre";
    const code = properties.BuildingCode || "SLC";
    const header = foodElement("div", "food-popup-header");
    header.append(
        foodElement("h2", "food-popup-title", "WUSA"),
        foodElement("p", "food-popup-subtitle", `${building} (${code})`)
    );
    root.appendChild(header);
    const tabs = createFoodTabs(root, [
        { key: "prices", label: "Price List" },
        { key: "hours", label: "Hours" }
    ], "wusa-popup");
    window.FoodHours.render(tabs.panels.hours, properties, "wusa");

    const menu = foodElement("div", "wusa-store-menu");
    const detail = foodElement("div", "wusa-store-detail");
    detail.hidden = true;
    const detailHeader = foodElement("div", "wusa-store-detail-header");
    const storeTitle = foodElement("h3", "wusa-store-detail-title");
    const back = foodElement("button", "wusa-back-button", "←");
    back.type = "button";
    back.title = "Back to WUSA stores";
    back.setAttribute("aria-label", "Back to WUSA stores");
    const storePrices = foodElement("div", "wusa-store-food-prices");
    detailHeader.append(storeTitle, back);
    detail.append(detailHeader, storePrices);

    function showStoreMenu() {
        detail.hidden = true;
        menu.hidden = false;
        storeTitle.textContent = "";
        detail.dataset.storeName = "";
    }
    function showStore(storeName) {
        menu.hidden = true;
        detail.hidden = false;
        detail.dataset.storeName = storeName;
        storeTitle.textContent = storeName;
        if (foodDataState.status === "ready") {
            renderFoodPriceList(storePrices, findWusaStoreRows(storeName));
        } else {
            displayFoodMessage(storePrices, dataUnavailableMessage(), foodDataState.status === "error");
        }
        back.focus();
    }
    for (const store of WUSA_POPUP_STORES) {
        const button = foodElement("button", "wusa-store-button");
        button.type = "button";
        button.setAttribute("aria-label", `View ${store.name} food prices`);
        const logo = foodElement("img", "wusa-store-logo");
        logo.src = `icons/WUSA-popup/${store.image}`;
        logo.alt = store.name;
        logo.loading = "lazy";
        const fallback = foodElement("span", "wusa-store-fallback", store.name);
        fallback.hidden = true;
        logo.addEventListener("error", () => {
            logo.hidden = true;
            fallback.hidden = false;
        });
        button.append(logo, fallback);
        button.addEventListener("click", event => {
            event.stopPropagation();
            showStore(store.name);
        });
        menu.appendChild(button);
    }
    back.addEventListener("click", event => {
        event.stopPropagation();
        showStoreMenu();
    });
    tabs.panels.prices.append(menu, detail);
    root.addEventListener("click", event => event.stopPropagation());

    foodDataReady.then(() => {
        if (!detail.hidden && detail.dataset.storeName) {
            renderFoodPriceList(storePrices, findWusaStoreRows(detail.dataset.storeName));
        }
    });

    // Restore the store-logo selection whenever the Leaflet popup reopens.
    if (typeof map !== "undefined") {
        map.on("popupopen", event => {
            if (event.popup.getContent() !== root) return;
            tabs.selectTab("prices");
            showStoreMenu();
        });
    }
    return root;
}
