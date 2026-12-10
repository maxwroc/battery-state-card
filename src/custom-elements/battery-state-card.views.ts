import { html } from "lit";
import { IBatteryCollection } from "../battery-provider";
import { IBatteryGroup } from "../grouping";
import { BatteryStateCard } from "./battery-state-card";
import { BatteryStateEntity } from "./battery-state-entity";
import { icon } from "./battery-state-entity.views";

const header = (text: string | undefined) => text && html`
<div class="card-header">
    <div class="truncate">
        ${text}
    </div>
</div>
`;


export const collapsableWrapper = (model: IBatteryGroup, batteries: IBatteryCollection) => {
    const elemId = "expander" + Math.random().toString().substr(2);
    return html`
<div class="expandWrapper entity-spacing">
    <div class="toggler" @click=${(e: MouseEvent) => (<HTMLElement>e.currentTarget).classList.toggle("expanded")}>
        ${icon(model.icon, model.iconColor)}
        <div class="name truncate">
            ${model.title}
            ${model.secondaryInfo ? html`<div class="secondary">${model.secondaryInfo}</div>` : null}
        </div>
        <div class="chevron">&lsaquo;</div>
    </div>
    <div class="groupItems">
        <div>
            ${model.batteryIds.map(id => batteryWrapper(batteries[id]))}
        </div>
    </div>
</div>
`
};


export const cardHtml = (model: BatteryStateCard) => html`
${model.dynamicStyles ? html`<style>${model.dynamicStyles}</style>` : ""}
<ha-card>
    ${header(model.header)}
    <div class="card-content">
        ${model.list.map(id => batteryWrapper(model.batteries[id]))}
        ${model.groups.map(g => collapsableWrapper(g, model.batteries))}
        ${model.list.length == 0 && model.groups.length == 0 ? html`<div class="empty-message">${model.emptyMessage}</div>` : ""}
    </div>
</ha-card>
`;

const batteryWrapper = (battery: BatteryStateEntity) => html`
<div class="entity-spacing">
    ${battery}
</div>
`;