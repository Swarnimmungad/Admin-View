import React from "react"
import type { Metadata, Viewport } from 'next'
import { Inter, Roboto_Mono } from 'next/font/google'

import './globals.css'

const _inter = Inter({ subsets: ['latin'] })
const _mono = Roboto_Mono({ subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'Admin View',
  description: 'Admin View employee security portal',
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  userScalable: true,
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="font-sans antialiased bg-gradient-cyber text-foreground">{children}</body>
    </html>
  )
}
