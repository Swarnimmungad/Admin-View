import { redirect } from 'next/navigation'

export default function Page() {
  redirect(process.env.NEXT_PUBLIC_MAIN_WEBSITE_URL || 'http://localhost:8080/')
}
