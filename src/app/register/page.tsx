import { Auth } from '@/components/growth/Auth'
export const metadata = {
  title: 'Create account',
  robots: { index: false, follow: false },
}
export default function Page() {
  return <Auth mode="register" />
}
