/**
 * Public API of the workspace feature: the app window with explorer, tabs, editors and settings.
 * See ARCHITECTURE.md §3.4.
 */
export { Workspace } from './components/Workspace';
export { hasOwnWork } from './example/exampleDraft';
export { flushSessions as saveOpenDocuments } from './sessions/sessionStore';
export { watchSystemTheme } from './state/themeStore';
