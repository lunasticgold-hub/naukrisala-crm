import { ChevronLeft } from 'lucide-react'
import Link from 'next/link'

export const Back = () => <Link href="/settings" className="-ml-2 mb-1 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-blue-text"><ChevronLeft size={18} /> Settings</Link>
