export type AppLocale = 'en-US' | 'ko-KR'
export interface SessionUser {
  id: string
  email: string
  locale: AppLocale
}
