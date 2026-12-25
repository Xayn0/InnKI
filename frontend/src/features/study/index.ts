/**
 * Public API of the study feature: booking sessions, the timer, and what became of them. It knows nothing
 * of folders and documents. The workspace tells it which notebooks there are. See ARCHITECTURE.md §3.11.
 */
export { BookButton } from './components/BookButton';
export { StudyPage } from './components/page/StudyPage';
export { StudyDialogs } from './components/StudyDialogs';
export { StudyStrip } from './components/StudyStrip';
export { TimerButton } from './components/timer/TimerButton';
export { provideNotebooks, type Notebook } from './state/notebookStore';
export { leaveStudy, loadStudy, saveStudyTime, startStudyClock } from './state/studyClock';
export { openStudyDialog } from './state/studyDialogStore';
