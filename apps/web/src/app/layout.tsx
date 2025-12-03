import React, { ReactNode } from 'react'
import '../globals.css'

export const metadata = {
  title: 'Bounty Platform',
  description: 'Web3 bounty platform for contributors and companies',
}

export default function RootLayout({
  children,
}: {
  children: ReactNode
}) {
  return (
    <html lang="en">
      <body>
        {children}
      </body>
    </html>
  )
}
