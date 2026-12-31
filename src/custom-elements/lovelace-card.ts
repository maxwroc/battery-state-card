import { LitElement, TemplateResult, html } from "lit";
import { HomeAssistantExt } from "../type-extensions";
import { throttledCall } from "../utils";
import { property } from "lit/decorators.js"

/**
 * Longer delays are not supported by browsers
 */
const maxTimerDelay = 2 ** 31 - 1;

/**
 * Lovelace UI component/card base
 */
export abstract class LovelaceCard<TConfig> extends LitElement {

    /**
     * Error
     */
    @property({ attribute: false })
    public error: Error | undefined;

    /**
     * Warning
     */
    @property({ attribute: false })
    public alert: { type?: "error" | "warning", title?: string, content?: TemplateResult | string } | undefined;

    /**
     * HomeAssistant object
     */
    private _hass: HomeAssistantExt | undefined;

    /**
     * Component/card config
     */
    protected config: TConfig;

    /**
     * Queue of the callbacks to call after next update
     */
    private updateNotifyQueue: { (): void }[] = [];

    /**
     * Whether config has been updated since the last internalUpdate call
     */
    private configUpdated = false;

    /**
     * Whether hass has been updated since the last internalUpdate call
     */
    private hassUpdated = false;

    /**
     * Number of the latest update, used to ignore results of the obsolete ones
     */
    private updateRevision = 0;

    /**
     * When the component should be updated even if there is no update from HA (timestamp)
     */
    public refreshTime: number | undefined;

    /**
     * Timer for the above
     */
    private refreshTimer: number | undefined;

    /**
     * Set when a parent component takes care about the refreshes. It has to update as well (sorting, groups, filters)
     * and this one may be not in the DOM (not attached yet or hidden).
     */
    public requestParentRefresh: (() => void) | undefined;

    /**
     * Safe update triggering function
     *
     * It happens quite often that setConfig or hassio setter are called few times
     * in the same execution path. We want to throttle such updates and handle just
     * the last one.
     */
    private triggerUpdate = throttledCall(async () => {

        const revision = ++this.updateRevision;
        this.alert = undefined;

        let error: unknown;
        try {
            await this.internalUpdate(this.configUpdated, this.hassUpdated);
        }
        catch (e: unknown) {
            error = e;
        }

        if (revision !== this.updateRevision) {
            // newer update is in progress (or done already), it takes care about the rest
            return;
        }

        this.error = undefined;
        if (typeof error === "string") {
            this.error = { message: error, name: "" };
        }
        else if (error instanceof Error) {
            this.error = error;
        }

        if (this.configUpdated) {
            // always rerender when config has changed
            this.requestUpdate();
        }

        this.configUpdated = false;
        this.hassUpdated = false;
        this.updateNotifyQueue.forEach(n => n());
        this.updateNotifyQueue = [];
        this.setupRefreshTimer();
    }, 100);

    connectedCallback() {
        super.connectedCallback();
        this.setupRefreshTimer();
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        window.clearTimeout(this.refreshTimer);
    }

    /**
     * Updates the component (and its parent) without waiting for an update from HA
     */
    requestRefresh = () => {
        if (this.requestParentRefresh) {
            this.requestParentRefresh();
        }
        else {
            // when it is not in the DOM it is done as soon as it gets there
            this.refreshTime = Date.now();
            this.setupRefreshTimer();
        }
    }

    private setupRefreshTimer() {
        window.clearTimeout(this.refreshTimer);

        if (this.refreshTime === undefined || this.requestParentRefresh || !this.isConnected) {
            return;
        }

        // when the time is too distant the update just sets the timer again
        const delay = Math.min(Math.max(this.refreshTime - Date.now(), 0), maxTimerDelay);
        this.refreshTimer = window.setTimeout(() => {
            this.refreshTime = undefined;
            this.hass = this.hass;
        }, delay);
    }

    /**
     * HomeAssistant object setter
     */
    set hass(hass: HomeAssistantExt | undefined) {
        this._hass = hass;
        this.hassUpdated = true;
        this.triggerUpdate();
    }

    /**
     * HomeAssistant object getter
     */
    get hass(): HomeAssistantExt | undefined {
        return this._hass;
    }

    /**
     * Helper getter to wait for an update to finish
     */
    get cardUpdated() {
        return new Promise<void>((resolve) => this.updateNotifyQueue.push(resolve));
    }

    /**
     * Func for setting card configuration
     * @param config Card config
     */
    setConfig(config: TConfig): void {
        // the original config is immutable
        this.config = JSON.parse(JSON.stringify(config));
        this.configUpdated = true;
        this.triggerUpdate();
    };

    /**
     * Handler called when updated happened
     * @param config Whether config has been updated since the last call
     * @param hass Whether Home Assistant has been updated since the last call
     */
    abstract internalUpdate(config: boolean, hass:boolean): Promise<void>;

    /**
     * Handler called when render was triggered and updated HTML template is required
     */
    abstract internalRender(): TemplateResult<1>;

    /**
     * Handler called when exception was caught to let know the card
     */
    abstract onError(): void;

    render(): TemplateResult<1> {
        if (this.error) {
            this.onError();
            return errorHtml(this.tagName, "Exception: " + this.error.message, this.error.stack);
        }

        if (this.alert) {
            return html`<ha-alert alert-type="${this.alert.type || "warning"}" title="${this.alert.title || this.tagName}">${this.alert.content}</ha-alert>`;
        }

        return this.internalRender();
    }
}

const errorHtml = (cardName: string, message: string, content: string | undefined) => html`
<ha-alert alert-type="error" title="${cardName}">
    <p>
        <strong>${message}</strong>
    <p>
    <ol>
        <li>
            Please check if the problem was reported already<br />
            Click <a target="_blank" href="https://github.com/maxwroc/battery-state-card/issues?q=is%3Aissue+${encodeURIComponent(message)}">here</a> to search
        </li>
        <li>
            If it wasn't please consider creating one<br />
            Click <a target="_blank" href="https://github.com/maxwroc/battery-state-card/issues/new?assignees=&labels=bug&projects=&template=bug_report.md&title=${encodeURIComponent(message)}">here</a> to create<br />
            Please copy-paste the below stack trace.
        </li>
    </ol>
    <pre>${content}</pre>
</ha-alert>
`;