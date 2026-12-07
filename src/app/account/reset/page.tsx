import { Recovery } from '@/components/growth/Auth'
export const metadata = {
  title: 'Choose a password',
  robots: { index: false, follow: false },
}
export default function Page() {
  return <Recovery purpose="reset" />
}
