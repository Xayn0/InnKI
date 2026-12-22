/**
 * Which documents are open and where: one or two editor groups side by side, each with its tabs.
 * Pure functions; every change returns a new layout.
 *
 * Invariants: there is always at least one group, a group of a split is never empty, and a
 * document appears at most once per group.
 */

export interface EditorGroup {
  id: string;
  /** Document ids in tab order. */
  tabs: string[];
  /** Null only when the group has no tabs. */
  activeTab: string | null;
}

export interface EditorLayout {
  groups: EditorGroup[];
  focusedGroupId: string;
}

/** A tab is identified by its group too, because both groups may show the same document. */
export interface TabRef {
  groupId: string;
  documentId: string;
}

/** A place in a tab strip: before the tab that is now at `index`. */
export interface TabPosition {
  groupId: string;
  index: number;
}

const GROUP_IDS = ['group-1', 'group-2'] as const;

export function createEditorLayout(): EditorLayout {
  const group: EditorGroup = { id: GROUP_IDS[0], tabs: [], activeTab: null };
  return { groups: [group], focusedGroupId: group.id };
}

/* ---------------------------------- Queries ---------------------------------------------- */

export function isSameTab(a: TabRef, b: TabRef): boolean {
  return a.groupId === b.groupId && a.documentId === b.documentId;
}

export function focusedGroup(layout: EditorLayout): EditorGroup {
  const group = layout.groups.find(({ id }) => id === layout.focusedGroupId) ?? layout.groups[0];
  if (!group) throw new Error('An editor layout has at least one group');
  return group;
}

export function focusedDocumentId(layout: EditorLayout): string | null {
  return focusedGroup(layout).activeTab;
}

export function openDocumentIds(layout: EditorLayout): Set<string> {
  return new Set(layout.groups.flatMap((group) => group.tabs));
}

/**
 * The tabs of all groups as one list, for screens that show a single group. A document open in
 * both groups is listed once, as the focused group's tab.
 */
export function mergedTabs(layout: EditorLayout): TabRef[] {
  const focused = focusedGroup(layout);
  return layout.groups.flatMap((group) =>
    group.tabs
      .filter((documentId) => group === focused || !focused.tabs.includes(documentId))
      .map((documentId) => ({ groupId: group.id, documentId })),
  );
}

/* ---------------------------------- Changes ---------------------------------------------- */

export function focusGroup(layout: EditorLayout, groupId: string): EditorLayout {
  const exists = layout.groups.some(({ id }) => id === groupId);
  return exists && layout.focusedGroupId !== groupId
    ? { ...layout, focusedGroupId: groupId }
    : layout;
}

export function activateTab(layout: EditorLayout, { groupId, documentId }: TabRef): EditorLayout {
  const group = layout.groups.find(({ id }) => id === groupId);
  if (!group?.tabs.includes(documentId)) return layout;
  return focusGroup(replaceGroup(layout, { ...group, activeTab: documentId }), groupId);
}

/** Shows the document: in the group that already has it, or in a new tab of the focused group. */
export function openDocument(layout: EditorLayout, documentId: string): EditorLayout {
  const focused = focusedGroup(layout);
  const holder = [focused, ...layout.groups].find((group) => group.tabs.includes(documentId));
  if (holder) return activateTab(layout, { groupId: holder.id, documentId });

  const activeIndex = focused.activeTab === null ? -1 : focused.tabs.indexOf(focused.activeTab);
  return replaceGroup(layout, insertTab(focused, documentId, activeIndex + 1));
}

export function closeTab(layout: EditorLayout, { groupId, documentId }: TabRef): EditorLayout {
  const group = layout.groups.find(({ id }) => id === groupId);
  if (!group) return layout;
  return withoutEmptyGroups(replaceGroup(layout, removeTab(group, documentId)));
}

/** Closes every tab whose document is not in `documentIds`. */
export function retainDocuments(
  layout: EditorLayout,
  documentIds: ReadonlySet<string>,
): EditorLayout {
  const missing = [...openDocumentIds(layout)].filter((id) => !documentIds.has(id));
  if (missing.length === 0) return layout;
  return withoutEmptyGroups({
    ...layout,
    groups: layout.groups.map((group) => missing.reduce(removeTab, group)),
  });
}

/** Also shows the document in the other group, creating that group if there is only one. */
export function splitRight(layout: EditorLayout, documentId: string): EditorLayout {
  const other = layout.groups.find(({ id }) => id !== layout.focusedGroupId);
  if (!other) return addGroup(layout, documentId);
  const target = other.tabs.includes(documentId)
    ? other
    : insertTab(other, documentId, other.tabs.length);
  return activateTab(replaceGroup(layout, target), { groupId: other.id, documentId });
}

export function moveTab(layout: EditorLayout, tab: TabRef, position: TabPosition): EditorLayout {
  const source = layout.groups.find(({ id }) => id === tab.groupId);
  const target = layout.groups.find(({ id }) => id === position.groupId);
  if (!source?.tabs.includes(tab.documentId) || !target) return layout;

  // The target group may already list the document: as the moved tab itself, or as a duplicate
  // that the moved tab replaces. Taking it out shifts the positions after it by one.
  const oldIndex = target.tabs.indexOf(tab.documentId);
  const index = oldIndex >= 0 && oldIndex < position.index ? position.index - 1 : position.index;
  const cleared = removeTab(target, tab.documentId);

  const taken = replaceGroup(layout, removeTab(source, tab.documentId));
  const moved = replaceGroup(taken, insertTab(cleared, tab.documentId, index));
  return withoutEmptyGroups({ ...moved, focusedGroupId: target.id });
}

/** Moves a tab to the other group, creating that group if there is only one. */
export function moveToOtherGroup(layout: EditorLayout, tab: TabRef): EditorLayout {
  const group = layout.groups.find(({ id }) => id === tab.groupId);
  const other = layout.groups.find(({ id }) => id !== tab.groupId);
  if (other) return moveTab(layout, tab, { groupId: other.id, index: other.tabs.length });
  // Moving the only tab away would leave nothing on the left.
  if (!group || group.tabs.length < 2) return layout;
  return addGroup(replaceGroup(layout, removeTab(group, tab.documentId)), tab.documentId);
}

/* ---------------------------------- Helpers ---------------------------------------------- */

function insertTab(group: EditorGroup, documentId: string, index: number): EditorGroup {
  const tabs = [...group.tabs.slice(0, index), documentId, ...group.tabs.slice(index)];
  return { ...group, tabs, activeTab: documentId };
}

/** Closing the active tab activates its right neighbor, or the left one at the end. */
function removeTab(group: EditorGroup, documentId: string): EditorGroup {
  const index = group.tabs.indexOf(documentId);
  if (index < 0) return group;
  const tabs = group.tabs.filter((id) => id !== documentId);
  const activeTab =
    group.activeTab === documentId ? (tabs[index] ?? tabs.at(-1) ?? null) : group.activeTab;
  return { ...group, tabs, activeTab };
}

function replaceGroup(layout: EditorLayout, group: EditorGroup): EditorLayout {
  return { ...layout, groups: layout.groups.map((old) => (old.id === group.id ? group : old)) };
}

function addGroup(layout: EditorLayout, documentId: string): EditorLayout {
  const id = GROUP_IDS.find((candidate) => layout.groups.every((group) => group.id !== candidate));
  if (!id) return layout;
  const group: EditorGroup = { id, tabs: [documentId], activeTab: documentId };
  return { groups: [...layout.groups, group], focusedGroupId: id };
}

function withoutEmptyGroups(layout: EditorLayout): EditorLayout {
  const filled = layout.groups.filter((group) => group.tabs.length > 0);
  const groups = filled.length > 0 ? filled : layout.groups.slice(0, 1);
  const focused = groups.find(({ id }) => id === layout.focusedGroupId) ?? groups[0];
  return { groups, focusedGroupId: focused?.id ?? layout.focusedGroupId };
}

/* ---------------------------------- Persistence ------------------------------------------ */

/** Reads a layout saved as JSON. Anything malformed yields an empty layout. */
export function parseEditorLayout(json: string | null): EditorLayout {
  try {
    const value: unknown = JSON.parse(json ?? 'null');
    return isEditorLayout(value) ? withoutEmptyGroups(value) : createEditorLayout();
  } catch {
    return createEditorLayout();
  }
}

function isEditorLayout(value: unknown): value is EditorLayout {
  if (typeof value !== 'object' || value === null) return false;
  const { groups, focusedGroupId } = value as Partial<EditorLayout>;
  return (
    typeof focusedGroupId === 'string' &&
    Array.isArray(groups) &&
    groups.length >= 1 &&
    groups.length <= GROUP_IDS.length &&
    groups.every(isEditorGroup)
  );
}

function isEditorGroup(value: unknown): value is EditorGroup {
  if (typeof value !== 'object' || value === null) return false;
  const { id, tabs, activeTab } = value as Partial<EditorGroup>;
  return (
    GROUP_IDS.some((known) => known === id) &&
    Array.isArray(tabs) &&
    tabs.every((tab) => typeof tab === 'string') &&
    (tabs.length === 0 ? activeTab === null : tabs.includes(activeTab ?? ''))
  );
}
