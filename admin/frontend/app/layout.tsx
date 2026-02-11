import React from "react"
import type { Metadata } from 'next'

import { Inter, Roboto_Mono } from 'next/font/google'

import './globals.css'

const _inter = Inter({ subsets: ['latin'] })
const _mono = Roboto_Mono({ subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'Admin View | Admin Console',
  description: 'Admin View security monitoring console',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className="dark">
      <body className="font-sans antialiased bg-background text-foreground">{children}</body>
    </html>
  )
}
