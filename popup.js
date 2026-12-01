// Popup builder for UW Food Services, Student Societies, colleges, and WUSA.
// These are temporary example prices. Real food data can be connected later.
const SAMPLE_STORE_NAME = "Evergreen Cafe";
const SAMPLE_FOOD_PRICES = [
    { item: "Sandwich", price: "$6.50" },
    { item: "Coffee", price: "$2.25" },
    { item: "Pizza Slice", price: "$4.50" }
];

let popupSequence = 0;

// Use textContent instead of HTML strings to safely display GeoJSON properties.
function popupElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

/**
 * Make the content for one Leaflet marker popup.
 * Supports food services, Student Societies, colleges, and WUSA.
 */
function createFoodPopup(properties, locationType) {
    // WUSA has a dedicated logo-based store selector.
    if (locationType === "wusa") {
        return createWusaPopup(properties);
    }

    const building = properties.BuildingName || "Unknown building";
    const code = properties.BuildingCode || "";
    const buildingLabel = code ? `${building} (${code})` : building;

    let title;
    let subtitle;
    let storeName = SAMPLE_STORE_NAME;

    if (locationType === "studentSociety") {
        title = properties.CnDName || "Student Society Food Location";
        subtitle = [
            properties.StudentSocietyName || properties.StudentSociety || "Student Society",
            buildingLabel
        ].join(" · ");
    } else if (locationType === "college") {
        title = properties.CollegeName || building;
        subtitle = [code, "College Food Location"].filter(Boolean).join(" · ");
        // Use the supplied name rather than the temporary Evergreen Cafe name.
        storeName = properties.StoreName || SAMPLE_STORE_NAME;
    } else {
        title = building;
        subtitle = [code, "UW Food Services"].filter(Boolean).join(" · ");
    }

    const popupId = ++popupSequence;
    const root = popupElement("div", "food-popup");

    // Location header.
    const header = popupElement("div", "food-popup-header");
    header.append(
        popupElement("h2", "food-popup-title", title),
        popupElement("p", "food-popup-subtitle", subtitle)
    );
    root.appendChild(header);

    // Three tabs immediately under the location title.
    const tabs = popupElement("div", "food-popup-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Food location details");

    const sections = popupElement("div", "food-popup-sections");
    const definitions = [
        { key: "prices", label: "Price List" },
        { key: "comparison", label: "Price Comparison" },
        { key: "hours", label: "Hours" }
    ];
    const buttons = {};
    const panels = {};

    for (const tab of definitions) {
        const button = popupElement("button", "food-popup-tab", tab.label);
        button.type = "button";
        button.id = `popup-${popupId}-tab-${tab.key}`;
        button.setAttribute("role", "tab");
        button.setAttribute("aria-controls", `popup-${popupId}-panel-${tab.key}`);
        if (tab.key === "hours") button.classList.add("food-popup-tab-hours");

        const panel = popupElement("section", "food-popup-panel");
        panel.id = `popup-${popupId}-panel-${tab.key}`;
        panel.setAttribute("role", "tabpanel");
        panel.setAttribute("aria-labelledby", button.id);

        tabs.appendChild(button);
        sections.appendChild(panel);
        buttons[tab.key] = button;
        panels[tab.key] = panel;
    }

    // Price List content, currently identical for every marker.
    panels.prices.appendChild(
        popupElement("h3", "food-popup-store", storeName)
    );
    panels.prices.appendChild(
        popupElement("h4", "food-popup-section-title", "Food prices")
    );

    const priceList = popupElement("div", "food-popup-price-list");
    for (const food of SAMPLE_FOOD_PRICES) {
        const row = popupElement("div", "food-popup-price-row");
        row.append(
            popupElement("span", "food-popup-item", food.item),
            popupElement("span", "food-popup-price", food.price)
        );
        priceList.appendChild(row);
    }
    panels.prices.appendChild(priceList);
    panels.prices.appendChild(
        popupElement(
            "p",
            "food-popup-note",
            "Illustrative prices only — not actual UW prices."
        )
    );

    // Comparison and Hours stay intentionally blank for now.
    panels.comparison.classList.add("food-popup-empty");
    panels.hours.classList.add("food-popup-empty");

    function showTab(tabKey) {
        for (const definition of definitions) {
            const active = definition.key === tabKey;
            buttons[definition.key].classList.toggle("is-active", active);
            buttons[definition.key].setAttribute("aria-selected", String(active));
            buttons[definition.key].tabIndex = active ? 0 : -1;
            panels[definition.key].hidden = !active;
        }
    }

    definitions.forEach((definition, index) => {
        const button = buttons[definition.key];
        button.addEventListener("click", (event) => {
            event.stopPropagation(); // Don't trigger other Leaflet map actions.
            showTab(definition.key);
        });

        // Arrow-key navigation for keyboard users.
        button.addEventListener("keydown", (event) => {
            if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
            event.preventDefault();
            const direction = event.key === "ArrowRight" ? 1 : -1;
            const next = definitions[(index + direction + definitions.length) % definitions.length];
            showTab(next.key);
            buttons[next.key].focus();
        });
    });

    root.append(tabs, sections);
    showTab("prices");
    return root;
}


// ============================================================
// WUSA-ONLY POPUP
// The four store logos are displayed in the requested order.
// Prices can be added to each store detail view later.
// ============================================================
function createWusaPopup(properties) {
    const root = popupElement("div", "food-popup food-popup--wusa");
    const buildingName = properties.BuildingName || "Student Life Centre";
    const buildingCode = properties.BuildingCode || "SLC";

    // Keep the WUSA heading, but use a different layout underneath.
    const header = popupElement("div", "food-popup-header");
    header.append(
        popupElement("h2", "food-popup-title", "WUSA"),
        popupElement(
            "p",
            "food-popup-subtitle",
            `${buildingName} (${buildingCode})`
        )
    );
    root.appendChild(header);

    // WUSA has two tabs only: Price List and Hours.
    const tabs = popupElement("div", "food-popup-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "WUSA location details");

    const priceTab = popupElement("button", "food-popup-tab is-active", "Price List");
    priceTab.type = "button";
    priceTab.setAttribute("role", "tab");
    priceTab.setAttribute("aria-selected", "true");

    const hoursTab = popupElement(
        "button", "food-popup-tab food-popup-tab-hours", "Hours"
    );
    hoursTab.type = "button";
    hoursTab.setAttribute("role", "tab");
    hoursTab.setAttribute("aria-selected", "false");
    hoursTab.tabIndex = -1;

    const uniqueId = ++popupSequence;
    priceTab.id = `popup-${uniqueId}-wusa-prices-tab`;
    hoursTab.id = `popup-${uniqueId}-wusa-hours-tab`;
    priceTab.setAttribute("aria-controls", `popup-${uniqueId}-wusa-prices-panel`);
    hoursTab.setAttribute("aria-controls", `popup-${uniqueId}-wusa-hours-panel`);
    tabs.append(priceTab, hoursTab);

    const sections = popupElement("div", "food-popup-sections");
    const pricePanel = popupElement("section", "food-popup-panel wusa-price-panel");
    pricePanel.id = `popup-${uniqueId}-wusa-prices-panel`;
    pricePanel.setAttribute("role", "tabpanel");
    pricePanel.setAttribute("aria-labelledby", priceTab.id);

    const hoursPanel = popupElement("section", "food-popup-panel food-popup-empty");
    hoursPanel.id = `popup-${uniqueId}-wusa-hours-panel`;
    hoursPanel.setAttribute("role", "tabpanel");
    hoursPanel.setAttribute("aria-labelledby", hoursTab.id);
    hoursPanel.hidden = true; // Intentionally blank for now.

    // Store menu: four clickable images, from top to bottom.
    const storeMenu = popupElement("div", "wusa-store-menu");
    const storeDetail = popupElement("div", "wusa-store-detail");
    storeDetail.hidden = true;

    const stores = [
        { name: "Flock Stop", file: "Flock Stop.png" },
        { name: "The Bomber", file: "The Bomber.png" },
        { name: "Chaska", file: "Chaska.png" },
        { name: "Smarty Pants", file: "Smarty Pants.png" }
    ];

    function openStore(storeName) {
        storeMenu.hidden = true;
        storeDetail.hidden = false;
        storeTitle.textContent = storeName;
        storeDetail.dataset.storeName = storeName;
        // No example prices: each store will have its own data later.
        backButton.focus();
    }

    for (const store of stores) {
        const button = popupElement("button", "wusa-store-button");
        button.type = "button";
        button.setAttribute("aria-label", `View ${store.name} prices`);

        const logo = popupElement("img", "wusa-store-logo");
        logo.src = `icons/WUSA-popup/${store.file}`;
        logo.alt = store.name;
        logo.loading = "lazy";

        // If an image is missing, still allow the store to be selected.
        const fallback = popupElement("span", "wusa-store-fallback", store.name);
        fallback.hidden = true;
        logo.addEventListener("error", () => {
            logo.hidden = true;
            fallback.hidden = false;
        });

        button.append(logo, fallback);
        button.addEventListener("click", event => {
            event.stopPropagation();
            openStore(store.name);
        });
        storeMenu.appendChild(button);
    }

    // Detail screen: selected store title and a light back-arrow button.
    const detailHeader = popupElement("div", "wusa-store-detail-header");
    const storeTitle = popupElement("h3", "wusa-store-detail-title");
    const backButton = popupElement("button", "wusa-back-button", "←");
    backButton.type = "button";
    backButton.setAttribute("aria-label", "Back to WUSA stores");
    backButton.title = "Back to stores";

    function showStoreMenu() {
        storeDetail.hidden = true;
        storeMenu.hidden = false;
        storeTitle.textContent = "";
        delete storeDetail.dataset.storeName;
    }

    backButton.addEventListener("click", event => {
        event.stopPropagation();
        showStoreMenu();
    });

    detailHeader.append(storeTitle, backButton);
    storeDetail.appendChild(detailHeader);
    // Store-specific food prices will be inserted below the title later.

    pricePanel.append(storeMenu, storeDetail);
    sections.append(pricePanel, hoursPanel);
    root.append(tabs, sections);

    function selectTab(which) {
        const pricesSelected = which === "prices";
        priceTab.classList.toggle("is-active", pricesSelected);
        hoursTab.classList.toggle("is-active", !pricesSelected);
        priceTab.setAttribute("aria-selected", String(pricesSelected));
        hoursTab.setAttribute("aria-selected", String(!pricesSelected));
        priceTab.tabIndex = pricesSelected ? 0 : -1;
        hoursTab.tabIndex = pricesSelected ? -1 : 0;
        pricePanel.hidden = !pricesSelected;
        hoursPanel.hidden = pricesSelected;
    }

    priceTab.addEventListener("click", event => {
        event.stopPropagation();
        selectTab("prices");
    });
    hoursTab.addEventListener("click", event => {
        event.stopPropagation();
        selectTab("hours");
    });

    // Keyboard navigation between the two tabs.
    for (const [button, which] of [
        [priceTab, "prices"], [hoursTab, "hours"]
    ]) {
        button.addEventListener("keydown", event => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const next = which === "prices" ? hoursTab : priceTab;
            const nextTab = which === "prices" ? "hours" : "prices";
            selectTab(nextTab);
            next.focus();
        });
    }

    // On every new opening, show the original four-store menu.
    // The map object exists when this function is called from basemap.js.
    if (typeof map !== "undefined") {
        map.on("popupopen", event => {
            if (event.popup.getContent() !== root) return;
            selectTab("prices");
            showStoreMenu();
        });
    }

    return root;
}
