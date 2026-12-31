import type { Metadata } from 'next';
import { API_BASE } from '@/lib/api';
import { EventPageClient } from './event-client';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  try {
    const res = await fetch(`${API_BASE}/public/events/${slug}`, { cache: 'no-store' });
    if (!res.ok) return { title: 'Event not found' };
    const ev = await res.json();
    const title = ev.seoTitle || ev.title || 'Event';
    const description = ev.seoDescription || ev.summary || 'Register on Evlentia.';
    return {
      title,
      description,
      openGraph: {
        title,
        description,
        images: ev.bannerUrl ? [{ url: ev.bannerUrl }] : undefined,
      },
    };
  } catch {
    return { title: 'Event' };
  }
}

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <EventPageClient slug={slug} />;
}
