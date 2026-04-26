'use client'

import React from 'react'
import { Navbar } from '@/components/navbar'
import { HeroSection } from '@/components/hero-section'
import { FeaturesSection } from '@/components/features-section'
import { Footer } from '@/components/footer'
import { EmployeeAuthModal } from '@/components/employee-auth-modal'

export default function Home() {
  const [openAuthModal, setOpenAuthModal] = React.useState(false)

  React.useEffect(() => {
    const onOpen = () => setOpenAuthModal(true)
    window.addEventListener('open-employee-auth', onOpen)
    return () => window.removeEventListener('open-employee-auth', onOpen)
  }, [])

  return (
    <main className="min-h-screen">
      <Navbar />
      <HeroSection />
      <FeaturesSection />
      <Footer />
      <EmployeeAuthModal open={openAuthModal} onClose={() => setOpenAuthModal(false)} />
    </main>
  )
}
