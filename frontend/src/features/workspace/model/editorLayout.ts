export interface EditorGroup {
  id: string;

  tabs: string[];

  activeTab: string | null;
}

export interface EditorLayout {
  groups: EditorGroup[];
  focusedGroupId: string;
}

export interface TabRef {
  groupId: string;
  documentId: string;
}

export interface TabPosition {
  groupId: string;
  index: number;
}

const GROUP_IDS = ['group-1', 'group-2'] as const;

export function createEditorLayout(): EditorLayout {
  const group: EditorGroup = { id: GROUP_IDS[0], tabs: [], activeTab: null };
  return { groups: [group], focusedGroupId: group.id };
}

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

export function mergedTabs(layout: EditorLayout): TabRef[] {
  const focused = focusedGroup(layout);
  return layout.groups.flatMap((group) =>
    group.tabs
      .filter((documentId) => group === focused || !focused.tabs.includes(documentId))
      .map((documentId) => ({ groupId: group.id, documentId })),
  );
}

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

  const oldIndex = target.tabs.indexOf(tab.documentId);
  const index = oldIndex >= 0 && oldIndex < position.index ? position.index - 1 : position.index;
  const cleared = removeTab(target, tab.documentId);

  const taken = replaceGroup(layout, removeTab(source, tab.documentId));
  const moved = replaceGroup(taken, insertTab(cleared, tab.documentId, index));
  return withoutEmptyGroups({ ...moved, focusedGroupId: target.id });
}

export function moveToOtherGroup(layout: EditorLayout, tab: TabRef): EditorLayout {
  const group = layout.groups.find(({ id }) => id === tab.groupId);
  const other = layout.groups.find(({ id }) => id !== tab.groupId);
  if (other) return moveTab(layout, tab, { groupId: other.id, index: other.tabs.length });

  if (!group || group.tabs.length < 2) return layout;
  return addGroup(replaceGroup(layout, removeTab(group, tab.documentId)), tab.documentId);
}

function insertTab(group: EditorGroup, documentId: string, index: number): EditorGroup {
  const tabs = [...group.tabs.slice(0, index), documentId, ...group.tabs.slice(index)];
  return { ...group, tabs, activeTab: documentId };
}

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
