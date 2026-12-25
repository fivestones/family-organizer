import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { DeviceActivationForm } from '@/components/auth/DeviceActivationForm';
import { recognizeBrowser } from '@/lib/device-auth-server';

export const dynamic = 'force-dynamic';

type ActivatePageProps = {
    searchParams?: Promise<{ key?: string }>;
};

export default async function ActivatePage({ searchParams }: ActivatePageProps) {
    if ((await recognizeBrowser(await cookies())).authorized) redirect('/');

    const params = searchParams ? await searchParams : undefined;
    return <DeviceActivationForm initialKey={params?.key || ''} />;
}
