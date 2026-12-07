import { Recovery } from '@/components/growth/Auth'
export const metadata = {
  title: 'Verify email',
  robots: { index: false, follow: false },
}
export default function Page() {
  return <Recovery purpose="verify" />
}
