import { emptyFilters, getFilterOptions } from "./filters.js";
import type { Paper } from "./types.js";

export function mountFilters(host: HTMLElement, papers: Paper[], onChange: () => void) {
    const state = emptyFilters();
    const options = getFilterOptions(papers);
    const toggle = host.querySelector<HTMLButtonElement>("[data-filter-toggle]")!;
    const panel = host.querySelector<HTMLElement>("[data-filter-panel]")!;
    const clear = host.querySelector<HTMLButtonElement>("[data-filter-clear]")!;
    const chips = host.querySelector<HTMLElement>("[data-filter-chips]")!;
    const area = host.querySelector<HTMLSelectElement>("[data-filter-area]")!;
    const year = host.querySelector<HTMLSelectElement>("[data-filter-year]")!;
    const tagButton = host.querySelector<HTMLButtonElement>("[data-tag-toggle]")!;
    const tagMenu = host.querySelector<HTMLElement>("[data-tag-menu]")!;
    const tagSearch = host.querySelector<HTMLInputElement>("[data-tag-search]")!;
    const tagList = host.querySelector<HTMLElement>("[data-tag-list]")!;
    const noTags = host.querySelector<HTMLElement>("[data-tag-empty]")!;
    const match = host.querySelector<HTMLSelectElement>("[data-tag-match]")!;
    const matchField = match.parentElement!;
    const missing = host.querySelector<HTMLInputElement>("[data-filter-missing]")!;
    const listeners = new AbortController();
    const { signal } = listeners;
    const view = host.ownerDocument.defaultView!;

    area.replaceChildren(new Option("All research areas", ""), ...options.areas.map(value => new Option(value, value)));
    year.replaceChildren(new Option("All years", ""), ...options.years.map(value => new Option(String(value), String(value))));
    const tagOptions = options.tags.map(tag => {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.value = tag;
        input.addEventListener("change", () => toggleTag(tag), { signal });
        const text = document.createElement("span");
        text.textContent = tag;
        label.append(input, text);
        tagList.append(label);
        return { tag, label, input };
    });

    function searchTags() {
        const query = tagSearch.value.trim().toLowerCase();
        let visible = 0;
        for (const { tag, label } of tagOptions) {
            label.hidden = !tag.toLowerCase().includes(query);
            if (!label.hidden) visible++;
        }
        noTags.hidden = visible !== 0;
        tagList.scrollTop = 0;
    }

    function positionMenu() {
        if (tagMenu.hidden) return;
        const rect = tagButton.getBoundingClientRect();
        const viewport = view.visualViewport;
        const top = viewport?.offsetTop ?? 0;
        const bottom = top + (viewport?.height ?? view.innerHeight);
        const left = viewport?.offsetLeft ?? 0;
        const right = left + (viewport?.width ?? view.innerWidth);
        const gap = parseFloat(getComputedStyle(tagMenu).paddingTop) || 0;
        const below = bottom - rect.bottom - 2 * gap;
        const above = rect.top - top - 2 * gap;
        tagMenu.style.maxHeight = "";
        const openAbove = below < tagMenu.offsetHeight && above > below;
        const available = Math.max(0, openAbove ? above : below);
        const overlay = available < tagSearch.offsetHeight * 2;
        const height = overlay ? bottom - top - 2 * gap : available;
        const width = Math.min(rect.width, right - left - 2 * gap);
        tagMenu.style.width = `${Math.max(0, width)}px`;
        tagMenu.style.left = `${Math.max(left + gap, Math.min(rect.left, right - gap - width))}px`;
        tagMenu.style.maxHeight = `${height}px`;
        tagMenu.style.top = `${overlay ? top + gap : openAbove ? rect.top - gap - tagMenu.offsetHeight : rect.bottom + gap}px`;
    }

    function closeMenu(focus = false) {
        tagMenu.hidden = true;
        tagButton.setAttribute("aria-expanded", "false");
        if (focus) tagButton.focus();
    }

    function openMenu(keyboard: boolean) {
        tagSearch.value = "";
        searchTags();
        tagMenu.hidden = false;
        tagButton.setAttribute("aria-expanded", "true");
        positionMenu();
        if (keyboard) tagSearch.focus({ preventScroll: true });
    }

    function sync() {
        area.value = state.area;
        year.value = state.year;
        match.value = state.tagMatch;
        missing.checked = state.missingTags;
        matchField.hidden = state.tags.length < 2;
        tagButton.textContent = state.tags.length ? `${state.tags.length} selected` : "Select tags";
        const active = Number(!!state.area) + Number(!!state.year) + state.tags.length + Number(state.missingTags);
        toggle.textContent = active ? `Filters (${active})` : "Filters";
        clear.hidden = !active;
        chips.hidden = !active;
        chips.replaceChildren();

        const chip = (label: string, remove: () => void) => {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = `${label} ×`;
            button.setAttribute("aria-label", `Remove filter ${label}`);
            button.addEventListener("click", () => {
                remove();
                sync();
                toggle.focus({ preventScroll: true });
                onChange();
            });
            chips.append(button);
        };
        if (state.area) chip(state.area, () => { state.area = ""; });
        if (state.year) chip(state.year, () => { state.year = ""; });
        for (const tag of state.tags) chip(tag, () => { state.tags = state.tags.filter(value => value !== tag); });
        if (state.missingTags) chip("Missing tags", () => { state.missingTags = false; });
        for (const { tag, input } of tagOptions) input.checked = state.tags.includes(tag);
        positionMenu();
    }

    function update() {
        sync();
        onChange();
    }

    function toggleTag(tag: string) {
        if (!options.tags.includes(tag)) return;
        state.tags = state.tags.includes(tag) ? state.tags.filter(value => value !== tag) : [...state.tags, tag];
        update();
    }

    toggle.addEventListener("click", () => {
        panel.hidden = !panel.hidden;
        toggle.setAttribute("aria-expanded", String(!panel.hidden));
        if (panel.hidden) closeMenu();
    }, { signal });
    clear.addEventListener("click", () => {
        Object.assign(state, emptyFilters());
        closeMenu();
        update();
        toggle.focus({ preventScroll: true });
    }, { signal });
    area.addEventListener("change", () => { state.area = area.value; update(); }, { signal });
    year.addEventListener("change", () => { state.year = year.value; update(); }, { signal });
    missing.addEventListener("change", () => { state.missingTags = missing.checked; update(); }, { signal });
    match.addEventListener("change", () => {
        state.tagMatch = match.value === "any" ? "any" : "all";
        update();
    }, { signal });
    tagButton.addEventListener("click", event => {
        if (tagMenu.hidden) openMenu(event.detail === 0);
        else closeMenu();
    }, { signal });
    tagSearch.addEventListener("input", () => { searchTags(); positionMenu(); }, { signal });
    host.ownerDocument.addEventListener("click", event => {
        if (!tagMenu.hidden && event.target instanceof Node && !tagMenu.contains(event.target) && !tagButton.contains(event.target)) {
            closeMenu();
        }
    }, { signal });
    host.ownerDocument.addEventListener("keydown", event => {
        if (event.key === "Escape" && !tagMenu.hidden) {
            event.preventDefault();
            closeMenu(true);
        }
    }, { signal });
    view.addEventListener("resize", positionMenu, { signal });
    view.addEventListener("scroll", positionMenu, { signal });
    view.visualViewport?.addEventListener("resize", positionMenu, { signal });
    view.visualViewport?.addEventListener("scroll", positionMenu, { signal });

    sync();
    return { state, toggleTag, destroy: () => { closeMenu(); listeners.abort(); } };
}
