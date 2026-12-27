'use client';

import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { updateFamilyMember, type FamilyMember } from '@/lib/data';

const field = 'mt-1 h-10 w-full rounded-lg border border-[#D0D0D0] bg-white px-3 text-base text-[#1B1B1B] outline-none focus:ring-2 focus:ring-[#2C6BED] sm:text-sm';

/** How someone wants to hear of messages. It is theirs, on every device they log in to, but for this browser's leave to show any. */
export function NotificationSettings({ member, attempt, onClose }: { member: FamilyMember; attempt: (what: string, change: () => Promise<unknown>) => Promise<boolean>; onClose: () => void }) {
    const [leave, setLeave] = useState<NotificationPermission | null>(null);
    useEffect(() => {
        if ('Notification' in window) setLeave(window.Notification.permission);
    }, []);
    const save = (changes: Parameters<typeof updateFamilyMember>[1]) => void attempt('Unable to save the notification settings', () => updateFamilyMember(member.id, changes));
    const isQuiet = Boolean(member.messageQuietHoursEnabled);
    const isDigest = member.messageDigestMode === 'digest';

    return (
        <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DialogContent className="max-w-sm">
                <DialogHeader className="text-left">
                    <DialogTitle>Notifications</DialogTitle>
                    <DialogDescription>How you hear of new messages.</DialogDescription>
                </DialogHeader>
                {leave === 'default' ? (
                    <div className="flex items-center gap-3 rounded-xl bg-[#E3ECFD] p-3 text-sm">
                        <span className="flex-1">This browser isn’t allowed to show notifications yet.</span>
                        <Button size="sm" onClick={() => void window.Notification.requestPermission().then(setLeave)}>
                            Allow
                        </Button>
                    </div>
                ) : leave === 'denied' ? (
                    <p className="rounded-xl bg-[#F0F0F0] p-3 text-sm">Notifications are turned off for this site in the browser’s own settings.</p>
                ) : null}
                <label className="flex items-center justify-between gap-3 text-sm font-medium">
                    Quiet hours
                    <Switch checked={isQuiet} onCheckedChange={(messageQuietHoursEnabled) => save({ messageQuietHoursEnabled })} />
                </label>
                {isQuiet ? <p className="-mt-2 text-xs text-[#5E5E5E]">Messages wait until they end, except urgent ones.</p> : null}
                {isQuiet ? (
                    <div className="grid grid-cols-2 gap-3">
                        <label className="text-xs text-[#5E5E5E]">
                            From
                            <input type="time" value={(member.messageQuietHoursStart || '22:00').slice(0, 5)} onChange={(event) => event.target.value && save({ messageQuietHoursStart: event.target.value })} className={field} />
                        </label>
                        <label className="text-xs text-[#5E5E5E]">
                            To
                            <input type="time" value={(member.messageQuietHoursEnd || '07:00').slice(0, 5)} onChange={(event) => event.target.value && save({ messageQuietHoursEnd: event.target.value })} className={field} />
                        </label>
                    </div>
                ) : null}
                <label className="text-sm font-medium">
                    When a message comes
                    <select value={isDigest ? 'digest' : 'immediate'} onChange={(event) => save({ messageDigestMode: event.target.value as 'immediate' | 'digest' })} className={`${field} font-normal`}>
                        <option value="immediate">Tell me right away</option>
                        <option value="digest">Gather them and tell me together</option>
                    </select>
                </label>
                {isDigest ? (
                    <label className="text-xs text-[#5E5E5E]">
                        How often, in minutes
                        <input
                            type="number"
                            min={5}
                            max={240}
                            defaultValue={member.messageDigestWindowMinutes ?? 30}
                            onBlur={(event) => save({ messageDigestWindowMinutes: Math.min(240, Math.max(5, Number(event.target.value) || 30)) })}
                            className={field}
                        />
                    </label>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}
