import { beforeEach, describe, expect, it } from 'vitest';
import { createEditorLayout, openDocument, openDocumentIds } from '../model/editorLayout';
import { LOOSE_NOTES } from '../model/notebooks';
import { draft, folder } from '../testing/fixtures';
import { useEditorStore } from './editorStore';
import { useLibraryStore } from './libraryStore';
import { goHome, openInEditor, openNotebook, restorePlace, saveOpenTabs } from './navigation';
import { currentRoot, usePlaceStore } from './placeStore';

const openIds = () => [...openDocumentIds(useEditorStore.getState().layout)];
const place = () => usePlaceStore.getState().notebookId;

// As startWorkspace does it.
useEditorStore.subscribe(saveOpenTabs);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  usePlaceStore.setState({ notebookId: null, homeView: 'notebooks' });
  useEditorStore.getState().setLayout(createEditorLayout());
  useLibraryStore.setState({
    status: 'ready',
    folders: [folder('math'), folder('sheets', 'math'), folder('code')],
    documents: [
      draft('sets', 'math'),
      draft('sheet', 'sheets'),
      draft('graphs', 'code'),
      draft('x'),
    ],
  });
});

describe('notebooks', () => {
  it('each remember their own tabs', () => {
    openNotebook('math');
    openInEditor('sets');
    openInEditor('sheet');
    openNotebook('code');
    expect(openIds()).toEqual([]);
    openInEditor('graphs');
    goHome();
    expect(openIds()).toEqual([]);
    openNotebook('math');
    expect(openIds()).toEqual(['sets', 'sheet']);
    openNotebook('code');
    expect(openIds()).toEqual(['graphs']);
  });

  it('open by themselves for a document in them', () => {
    openNotebook('math');
    openInEditor('graphs');
    expect(place()).toBe('code');
    expect(openIds()).toEqual(['graphs']);
    openInEditor('x');
    expect(place()).toBe(LOOSE_NOTES);
  });

  it('say where new things go', () => {
    expect(currentRoot()).toBeNull();
    openNotebook('math');
    expect(currentRoot()).toBe('math');
    openNotebook(LOOSE_NOTES);
    expect(currentRoot()).toBeNull();
  });

  it('take over the tabs from before there were notebooks', () => {
    const layout = ['graphs', 'sets'].reduce(openDocument, createEditorLayout());
    localStorage.setItem('innki.tabs.local', JSON.stringify(layout));
    openNotebook('math');
    expect(openIds()).toEqual(['sets']);
  });
});

describe('restorePlace', () => {
  it('comes back to the notebook after a reload', () => {
    openNotebook('math');
    openInEditor('sets');
    usePlaceStore.setState({ notebookId: null });
    restorePlace({ isSameUser: true });
    expect(place()).toBe('math');
    expect(openIds()).toEqual(['sets']);
  });

  it('restores saved tabs even when the notebook id was already loaded from sessionStorage', () => {
    openNotebook('math');
    openInEditor('sets');
    // Simulate a page reload: library starts loading, editorStore starts empty (without overwriting saved tabs), while placeStore initializes from sessionStorage.
    useLibraryStore.setState({ status: 'loading' });
    useEditorStore.getState().setLayout(createEditorLayout());
    useLibraryStore.setState({ status: 'ready' });
    restorePlace({ isSameUser: true });
    expect(place()).toBe('math');
    expect(openIds()).toEqual(['sets']);
  });

  it('goes to the dashboard for somebody else, or when the notebook is gone', () => {
    openNotebook('math');
    restorePlace({ isSameUser: false });
    expect(place()).toBeNull();

    openNotebook('math');
    useLibraryStore.setState({ folders: [], documents: [] });
    restorePlace({ isSameUser: true });
    expect(place()).toBeNull();
  });
});
