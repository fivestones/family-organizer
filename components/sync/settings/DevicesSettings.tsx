'use client';

import { DevicesSettings as Devices } from '@/components/devices/DevicesSettings';
import { useFamilyMembers } from '@/lib/data';
import { sessionHeaders } from '@/lib/powersync/session-token';

/** The household's devices, asked for under the signed-in parent's session. */
export default function DevicesSettings() {
    const { data: members } = useFamilyMembers();
    return <Devices headers={sessionHeaders} nameOf={(id) => members.find((member) => member.id === id)?.name} />;
}
