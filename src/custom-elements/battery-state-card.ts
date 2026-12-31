import { css, CSSResult, html, TemplateResult } from "lit"
import { LovelaceCard } from "./lovelace-card";
import { property } from "lit/decorators.js";
import { cardHtml } from "./battery-state-card.views";
import { BatteryProvider, IBatteryCollection } from "../battery-provider";
import { getBatteryGroups, IBatteryGroup } from "../grouping";
import sharedStyles from "./shared.css"
import cardStyles from "./battery-state-card.css"
import { getIdsOfSortedBatteries } from "../sorting";
import { safeGetConfigArrayOfObjects, getThemeStyles } from "../utils";
import defaultConfig from "../default-config";


/**
 * Battery Card element
 */
export class BatteryStateCard extends LovelaceCard<IBatteryStateCardConfig> {

    /**
     * Card title
     */
    @property({attribute: false})
    public header: string | undefined;

    /**
     * Message shown instead of hiding the card when there is nothing to show
     */
    @property({attribute: false})
    public emptyMessage: string | undefined;

    /**
     * Dynamic styles from theme and custom style config
     */
    @property({attribute: false})
    public dynamicStyles: string = "";

    /**
     * List of entity IDs to render (without group)
     */
    @property({attribute:false})
    public list: string[] = [];

    /**
     * List of groups (containing list of entity IDs to render)
     */
    @property({attribute: false})
    public groups: IBatteryGroup[] = [];

    /**
     * Battery elements generator class
     */
    private batteryProvider: BatteryProvider;

    /**
     * Battery elements (all known, not sorted nor grouped)
     */
    public batteries: IBatteryCollection = {};

    /**
     * Keeps the card attached while Home Assistant's card wrapper is hidden,
     * so it can show itself again when batteries match the filters
     */
    public connectedWhileHidden = true;

    /**
     * Whether the batteries were resolved from Home Assistant states at least once
     */
    private batteriesResolved = false;

    /**
     * Card CSS styles
     */
    static get styles(): CSSResult {
        return css(<any>[sharedStyles + cardStyles]);
    }

    async internalUpdate(configUpdated: boolean, hassUpdated: boolean) {
        if (this.batteryProvider == undefined || configUpdated) {
            // resolve aliases before merging so user-provided aliases override their default counterparts
            if (this.config.filters && !this.config.filter) {
                this.config.filter = this.config.filters;
            }

            if (this.config.group && !this.config.collapse) {
                this.config.collapse = this.config.group;
            }

            if (this.config.default_config_base !== false) {
                const adjustedDefaultConfig = { ...defaultConfig };

                // if entities are provided by the user we don't want to apply default filters as they are meant for auto-adding entities
                if (this.config.entities) {
                    delete adjustedDefaultConfig.filter;
                }

                this.config = { ...adjustedDefaultConfig, ...this.config };
            } else if (Object.keys(this.config).length == 1) {
                // cloning default config
                this.config = { ... defaultConfig };
            }

            this.batteryProvider = new BatteryProvider(this.config, this.requestRefresh);
        }

        if (hassUpdated) {
            await this.batteryProvider.update(this.hass!);
            this.batteriesResolved = true;
        }

        this.header = this.config.title;
        this.emptyMessage = this.config.empty_message;

        // Apply theme styles to host element via style attribute
        const themeStyles = getThemeStyles(<any>this.hass, this.config.theme);
        this.style.cssText = themeStyles || "";

        // Custom style config goes into shadow DOM style block
        this.dynamicStyles = this.config.style || "";

        this.batteries = this.batteryProvider.getBatteries();

        // the earliest moment when any of the batteries needs an update
        this.refreshTime = Object.values(this.batteries)
            .map(b => b.refreshTime)
            .reduce((min, time) => min === undefined || time !== undefined && time < min ? time : min, undefined);

        const indexes = getIdsOfSortedBatteries(this.config, this.batteries)
            // we don't want to have any batteries which are hidden
            .filter(id => !this.batteries[id].isHidden);

        const groupingResult = getBatteryGroups(this.batteries, indexes, this.config.collapse, this.batteryProvider.groupsData);

        // we want to avoid render triggering
        if (JSON.stringify(groupingResult.list) != JSON.stringify(this.list)) {
            this.list = groupingResult.list;
        }

        // we want to avoid render triggering
        if (JSON.stringify(groupingResult.groups) != JSON.stringify(this.groups)) {
             this.groups = groupingResult.groups;
        }
    }

    internalRender(): TemplateResult<1> {
        // with empty_message set the card stays visible (showing the message) once batteries are resolved
        if (this.list.length == 0 && this.groups.length == 0 && !(this.emptyMessage && this.batteriesResolved)) {
            // if there are no entities to show we don't want to render anything
            this.style.display = "none";
            // hiding the container only after the first update to avoid layout shifts while loading
            this.setHidden(this.batteriesResolved);
            return html``;
        }

        this.style.removeProperty("display");
        this.setHidden(false);

        return cardHtml(this);
    }

    onError(): void {
        this.style.removeProperty("display");
        this.setHidden(false);
    }

    /**
     * Lets the parent container (e.g. hui-card in sections view) know that it
     * should hide or show itself, so an empty card doesn't leave a gap
     */
    private setHidden(hidden: boolean) {
        if (this.hidden == hidden) {
            return;
        }

        this.hidden = hidden;
        this.dispatchEvent(new CustomEvent("card-visibility-changed", {
            detail: { value: !hidden },
            bubbles: true,
            composed: true,
        }));
    }

    /**
     * Gets the height of your card.
     *
     * Home Assistant uses this to automatically distribute all cards over
     * the available columns. One is equal 50px.
     *
     * Unfortunately this func is called only once when layout is being
     * rendered thus in case of dynamic number of entities (based on filters)
     * we cannot provide any reasonable estimation.
     */
     getCardSize() {
        let size = safeGetConfigArrayOfObjects(this.config.entities, "entity").length || 1;

        if (this.config.collapse) {
            if (typeof this.config.collapse == "number") {
                // +1 to account the expand button
                return this.config.collapse + 1;
            }
            else {
                return this.config.collapse.length + 1;
            }
        }

        // +1 to account header
        return size + 1;
    }
}