import { Workspace } from '@/components/growth/Workspace'
export const metadata = {
  title: 'Business setup',
  robots: { index: false, follow: false },
}
export default function Page() {
  return <Workspace onboarding />
}
