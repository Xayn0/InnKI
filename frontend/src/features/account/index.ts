/**
 * Public API of the account feature: the parts of the settings about the user's profile, plan and data,
 * and the question whether the developer may read their notes. Signing in and out belongs to the auth
 * feature. See ARCHITECTURE.md §3.8.
 */
export { Avatar } from './components/Avatar';
export { DataSection } from './components/DataSection';
export { DeleteAccountSection } from './components/DeleteAccountSection';
export { PlanSection } from './components/PlanSection';
export { ProfileSection } from './components/ProfileSection';
export { ReadingQuestion } from './components/ReadingQuestion';
export { ReadingSection } from './components/ReadingSection';
export { SignInSection } from './components/SignInSection';
export { useProfile } from './state/profileStore';
