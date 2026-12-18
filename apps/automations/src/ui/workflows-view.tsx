import type { AutomationsHostStatus } from "@brainstorm-os/sdk-types";
import { PropertyKind, type PropertySpec } from "@brainstorm-os/sdk/fancy-grid";
import type { TFunction } from "@brainstorm-os/sdk/i18n";
import { Icon, IconName } from "@brainstorm-os/sdk/icon";
import type { AnchoredMenuItem } from "@brainstorm-os/sdk/object-menu";
import { type ReactElement, useCallback, useMemo } from "react";
import { type AUTOMATIONS_I18N, plural, t } from "../i18n";
import type { AutomationsI18nKey } from "../i18n";
import { useAutomationsT } from "../i18n-hooks";
import { WORKFLOW_TEMPLATES, type WorkflowTemplate } from "../logic/templates";
import type { LoadedWorkflow } from "../storage/automation-repository";
import { AuTable, ROW_MENU_WIDTH, type RowActions } from "./au-table";
import { RowMenu } from "./row-menu";
import type { StatusBanner } from "./status";

export type WorkflowsViewProps = {
	workflows: LoadedWorkflow[];
	status: StatusBanner | null;
	/** Automation-host designation for this device (11b.15) — null until the
	 *  shell reports it, or when running outside the shell. */
	hostStatus: AutomationsHostStatus | null;
	onClaimHost: () => void;
	showTemplates: boolean;
	canTransferFiles: boolean;
	onToggleTemplates: () => void;
	onNewWorkflow: () => void;
	onEditWorkflow: (workflow: LoadedWorkflow) => void;
	onImport: () => void;
	onAddTemplate: (template: WorkflowTemplate) => void;
	onToggleWorkflow: (workflow: LoadedWorkflow) => void;
	onCopyWorkflow: (workflow: LoadedWorkflow) => void;
	onExportWorkflow: (workflow: LoadedWorkflow) => void;
	/** Manual trigger ("Run now") — absent outside the shell. */
	onRunWorkflow?: ((workflow: LoadedWorkflow) => void) | undefined;
};

function TemplateGallery({
	onCancel,
	onAdd,
	dismissible,
}: {
	onCancel: () => void;
	onAdd: (template: WorkflowTemplate) => void;
	/** Show the Cancel affordance. False when the gallery IS the empty state
	 *  (no workflows yet) — there's nothing to dismiss back to. */
	dismissible: boolean;
}): ReactElement {
	return (
		<div className="au-templates">
			<div className="au-templates__head">
				<h2 className="au-templates__title">{t("templates.title")}</h2>
				{dismissible ? (
					<button type="button" className="bs-btn bs-btn--neutral" onClick={onCancel}>
						{t("templates.cancel")}
					</button>
				) : null}
			</div>
			<ul className="au-templates__grid">
				{WORKFLOW_TEMPLATES.map((template) => (
					<li key={template.id} className="au-template">
						<span className="au-template__name">
							{t(`template.${template.id}.name` as AutomationsI18nKey)}
						</span>
						<p className="au-template__desc">{t(`template.${template.id}.desc` as AutomationsI18nKey)}</p>
						<span className="au-template__trigger">
							{t(`template.${template.id}.trigger` as AutomationsI18nKey)}
						</span>
						<button type="button" className="bs-btn" data-bs-primary="" onClick={() => onAdd(template)}>
							{t("templates.add")}
						</button>
					</li>
				))}
			</ul>
		</div>
	);
}

type WorkflowHandlers = Pick<
	WorkflowsViewProps,
	| "canTransferFiles"
	| "onEditWorkflow"
	| "onRunWorkflow"
	| "onToggleWorkflow"
	| "onCopyWorkflow"
	| "onExportWorkflow"
>;

function workflowActions(workflow: LoadedWorkflow, handlers: WorkflowHandlers): RowActions {
	const { def } = workflow;
	const { onRunWorkflow } = handlers;
	const items: AnchoredMenuItem[] = [
		{
			label: t("workflow.edit"),
			icon: IconName.Pencil,
			onSelect: () => handlers.onEditWorkflow(workflow),
		},
	];
	if (onRunWorkflow)
		items.push({
			label: t("workflow.runNow"),
			icon: IconName.Update,
			onSelect: () => onRunWorkflow(workflow),
		});
	items.push(
		{
			label: def.enabled ? t("workflow.disable") : t("workflow.enable"),
			icon: IconName.Check,
			onSelect: () => handlers.onToggleWorkflow(workflow),
		},
		{
			label: t("transfer.copy"),
			icon: IconName.Copy,
			onSelect: () => handlers.onCopyWorkflow(workflow),
		},
	);
	if (handlers.canTransferFiles)
		items.push({
			label: t("transfer.export"),
			icon: IconName.Download,
			onSelect: () => handlers.onExportWorkflow(workflow),
		});
	return { label: t("workflow.actions"), items };
}

function workflowProperties(
	tr: TFunction<typeof AUTOMATIONS_I18N>,
): PropertySpec<LoadedWorkflow>[] {
	return [
		{
			key: "name",
			kind: PropertyKind.Text,
			name: tr("workflows.column.name"),
			primary: true,
			getValue: (workflow) => workflow.def.name,
		},
		{
			key: "steps",
			kind: PropertyKind.Custom,
			name: tr("workflows.column.steps"),
			getValue: (workflow) => workflow.def.steps.length,
			cell: {
				render: (count: number) => (
					<span className="au-row__meta">
						{plural(count, "workflow.stepCount.one", "workflow.stepCount.other")}
					</span>
				),
				format: (count: number) => plural(count, "workflow.stepCount.one", "workflow.stepCount.other"),
			},
		},
		{
			key: "enabled",
			kind: PropertyKind.Custom,
			name: tr("workflows.column.status"),
			getValue: (workflow) => workflow.def.enabled,
			cell: {
				render: (enabled: boolean) => (
					<span className={`au-row__status au-row__status--${enabled ? "on" : "off"}`}>
						{enabled ? t("workflow.enabled") : t("workflow.disabled")}
					</span>
				),
				format: (enabled: boolean) => (enabled ? t("workflow.enabled") : t("workflow.disabled")),
			},
		},
	];
}

const workflowId = (workflow: LoadedWorkflow): string => workflow.id;

function WorkflowsTable({
	workflows,
	...handlers
}: WorkflowHandlers & { workflows: LoadedWorkflow[] }): ReactElement {
	const {
		canTransferFiles,
		onEditWorkflow,
		onRunWorkflow,
		onToggleWorkflow,
		onCopyWorkflow,
		onExportWorkflow,
	} = handlers;
	const tr = useAutomationsT();
	const properties = useMemo(() => workflowProperties(tr), [tr]);
	const actions = useCallback(
		(workflow: LoadedWorkflow) =>
			workflowActions(workflow, {
				canTransferFiles,
				onEditWorkflow,
				onRunWorkflow,
				onToggleWorkflow,
				onCopyWorkflow,
				onExportWorkflow,
			}),
		[
			canTransferFiles,
			onEditWorkflow,
			onRunWorkflow,
			onToggleWorkflow,
			onCopyWorkflow,
			onExportWorkflow,
		],
	);
	const trailing = useCallback(
		(workflow: LoadedWorkflow) => {
			const { label, items } = actions(workflow);
			return <RowMenu menuLabel={label} items={items} />;
		},
		[actions],
	);
	return (
		<AuTable
			id="automations-workflows"
			label={t("tab.workflows")}
			records={workflows}
			getId={workflowId}
			properties={properties}
			trailing={trailing}
			trailingLabel={t("workflow.actions")}
			trailingWidth={ROW_MENU_WIDTH}
			actions={actions}
		/>
	);
}

function HostStatusRow({
	hostStatus,
	onClaimHost,
}: {
	hostStatus: AutomationsHostStatus;
	onClaimHost: () => void;
}): ReactElement {
	const isHost = hostStatus.hostDeviceId === hostStatus.deviceId;
	const unset = hostStatus.hostDeviceId === null;
	const label = isHost ? t("host.thisDevice") : unset ? t("host.unset") : t("host.otherDevice");
	return (
		<div className={`au-host au-host--${isHost ? "self" : "other"}`} data-testid="host-status">
			<span className="au-host__face">
				<Icon name={isHost ? IconName.CheckCircle : IconName.Info} size={16} />
				<span className="au-host__label">{label}</span>
			</span>
			{isHost ? null : (
				<button type="button" className="bs-btn bs-btn--neutral au-host__claim" onClick={onClaimHost}>
					{unset ? t("host.claim") : t("host.takeOver")}
				</button>
			)}
		</div>
	);
}

export function WorkflowsView(props: WorkflowsViewProps): ReactElement {
	const { workflows, status, hostStatus, showTemplates, canTransferFiles } = props;
	return (
		<div className="au-section">
			{hostStatus ? <HostStatusRow hostStatus={hostStatus} onClaimHost={props.onClaimHost} /> : null}
			<div className="au-toolbar">
				{canTransferFiles ? (
					<button type="button" className="bs-btn bs-btn--neutral" onClick={props.onImport}>
						{t("transfer.import")}
					</button>
				) : null}
				<button type="button" className="bs-btn bs-btn--neutral" onClick={props.onToggleTemplates}>
					{t("templates.open")}
				</button>
				<button
					type="button"
					className="bs-btn"
					data-bs-primary=""
					data-testid="new-workflow"
					onClick={props.onNewWorkflow}
				>
					{t("workflows.new")}
				</button>
			</div>

			{status ? (
				<p className={`au-status au-status--${status.tone}`} role="status">
					{status.message}
				</p>
			) : null}

			{showTemplates || workflows.length === 0 ? (
				<TemplateGallery
					onCancel={props.onToggleTemplates}
					onAdd={props.onAddTemplate}
					dismissible={workflows.length > 0}
				/>
			) : null}

			{workflows.length > 0 ? (
				<WorkflowsTable
					workflows={workflows}
					canTransferFiles={canTransferFiles}
					onEditWorkflow={props.onEditWorkflow}
					onRunWorkflow={props.onRunWorkflow}
					onToggleWorkflow={props.onToggleWorkflow}
					onCopyWorkflow={props.onCopyWorkflow}
					onExportWorkflow={props.onExportWorkflow}
				/>
			) : null}
		</div>
	);
}
