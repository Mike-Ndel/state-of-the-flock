'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { ChevronLeft, Bell } from 'lucide-react';

interface TopBarProps {
  title: string;
  showBack?: boolean;
}

export function TopBar({ title, showBack = false }: TopBarProps) {
  const router = useRouter();

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-white px-4">
      <div className="flex items-center gap-2">
        {showBack ? (
          <button onClick={() => router.back()} aria-label="Back" className="p-1 -ml-1">
            <ChevronLeft size={22} />
          </button>
        ) : (
          <Image src="/logo.jpg" alt="First Love Church" width={28} height={28} className="rounded-sm" />
        )}
        <h1 className="text-base font-semibold text-text-primary">{title}</h1>
      </div>
      <button aria-label="Notifications" className="p-1">
        <Bell size={20} className="text-text-secondary" />
      </button>
    </header>
  );
}
