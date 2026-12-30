import { HomeAssistantExt } from "../type-extensions";
import { TemplateResult, html } from "lit";
import { BatteryStateEntity } from "./battery-state-entity";
import { DefaultIcon } from "../entity-fields/get-icon";

const relativeTimeTag = new RegExp("<rt>([^<]+)</rt>", "g");


/**
 * Replaces temporary RT tags with proper HA "relative-time" ones
 *
 * @param text Text to be processed
 * @param hass HomeAssistant instance
 * @returns Rendered templates
 */
const replaceTags = (text: string | undefined, hass?: HomeAssistantExt): TemplateResult[] => {
    if (!text) {
        return [];
    }

    const result: TemplateResult[] = [];
    let matches: RegExpExecArray | null;
    let currentPos = 0;

    while(matches = relativeTimeTag.exec(text)) {
        const matchPos = matches.index;

        if (matchPos !== currentPos) {
            result.push(html`${text.substring(currentPos, matchPos)}`);
        }

        result.push(html`<ha-relative-time .hass="${hass}" .datetime="${new Date(matches[1])}"></ha-relative-time>`);

        currentPos = matchPos + matches[0].length;
    }

    if (currentPos < text.length) {
        result.push(html`${text.substring(currentPos)}`);
    }

    return result;
}

export const secondaryInfo = (text?: string, hass?: HomeAssistantExt, color?: string) => text && html`
<div class="secondary" style="${color ? `color: ${color}` : ""}">${replaceTags(text, hass)}</div>
`;

export const icon = (icon: string | undefined, iconColor: string | undefined) =>  icon && html`
<div class="icon">
    <ha-icon
        style="color: ${iconColor}"
        icon="${icon}"
    ></ha-icon>
</div>
`;

export const customOrDefaultIcon = (model: BatteryStateEntity) => {
    if (model.icon === DefaultIcon) {
        return html`
<div class="icon">
    <ha-state-icon
        style="color: ${model.iconColor}"
        .hass="${model.hass}"
        .stateObj="${model.accessor?.state}"
    ></ha-state-icon>
</div>
`;
    }

    return icon(model.icon, model.iconColor);
}

export const batteryHtml = (model: BatteryStateEntity) => html`
${model.dynamicStyles ? html`<style>${model.dynamicStyles}</style>` : ""}
${customOrDefaultIcon(model)}
<div class="name truncate">
    ${model.name}
    ${secondaryInfo(model.secondaryInfo, model.hass, model.secondaryInfoColor)}
</div>
<div class="state">
    ${replaceTags(model.state, model.hass)}${unit(model.unit)}
</div>
`;

const unit = (unit: string | undefined) => unit && html`&nbsp;${unit}`;

export const debugOutput = (content: string) => {

    const actions = [{
        text: "Show / hide",
        action: (e: MouseEvent) => {
            const debugContent = <HTMLElement>(<HTMLElement>e.currentTarget)?.parentElement?.parentElement?.querySelector(".debug_expand");
            if (debugContent) {
                debugContent.style.display = debugContent.style.display === "none" ? "block" : "none";
            }
        }
    }];

    if (navigator.clipboard) {
        actions.push({
            text: "Copy to clipboard",
            action: () => navigator.clipboard.writeText(content),
        });
    }

    return html`<div>${actions.length && html`${ actions.map(a => html`[<a href="javascript:void(0);" @click="${(e: MouseEvent) => a.action(e)}">${a.text}</a>] `) }`}</div>
    <div class="debug_expand" style="display: none;">
    <p>Version: [VI]{version}[/VI]</p>
    <pre style="user-select: all">${content}</pre>
    </div>`
};