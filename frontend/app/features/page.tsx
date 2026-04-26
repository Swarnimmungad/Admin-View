import { Navbar } from '@/components/navbar'
import { FeaturesSection } from '@/components/features-section'
import { Footer } from '@/components/footer'

export const metadata = {
  title: 'Features - Admin View',
  description: 'Explore Admin View security capabilities',
}

export default function FeaturesPage() {
  return (
    <main className="min-h-screen">
      <Navbar />
      <div className="pt-16">
        <FeaturesSection />
      </div>
      <Footer />
    </main>
  )
}
