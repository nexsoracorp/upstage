import { Auth } from '@/components/growth/Auth'
export const metadata = {
  title: 'Log in',
  robots: { index: false, follow: false },
}
export default function Page() {
  return <Auth mode="login" />
}
