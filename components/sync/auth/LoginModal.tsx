'use client';

// The old app's sign-in dialog. Who is in the family comes from the device, which every session is sent; signing
// in is the session manager's, which asks the server.

import React, { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Loader2, ArrowLeft } from 'lucide-react';
import { useSession } from '@/components/sync/session';
import { useToast } from '@/components/ui/use-toast';
import { useFamilyMembers, useTimeOff } from '@/lib/data';
import { awayText } from '@/components/sync/chores/time-off-text';
import { useFamilyDay } from '@/components/sync/useFamilyDay';
import { getPhotoUrl } from '@/lib/photo-urls';
import { setRememberedOnThisBrowser } from './sign-in-timing';

interface LoginModalProps {
    isOpen: boolean;
    onClose: () => void;
}

/** What the server's refusals mean, in words; anything else is shown as the server said it. */
const SIGN_IN_FAILURES: Record<string, string> = {
    incorrect_pin: 'That PIN is not right.',
    pin_required: 'Enter the PIN.',
    too_many_attempts: 'Too many tries. Wait a little and try again.',
    member_not_found: 'That person is no longer in the family.',
};

export function LoginModal({ isOpen, onClose }: LoginModalProps) {
    const { toast } = useToast();
    const { manager } = useSession();
    // Parent sign-in starts out as a shared device's, as the old dialog's did.
    const isParentSessionSharedDevice = true;
    const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
    const [pin, setPin] = useState('');
    const [isVerifying, setIsVerifying] = useState(false);
    const [rememberMe, setRememberMe] = useState(false);
    const [parentSharedDevice, setParentSharedDevice] = useState(true);
    const { data: familyMembers, isLoading: isLoadingMembers, error: membersReadError } = useFamilyMembers();
    const membersError = membersReadError?.message ?? '';
    const { today } = useFamilyDay();
    const { data: timeOff } = useTimeOff({ enabled: isOpen });

    useEffect(() => {
        if (!isOpen) return;
        setSelectedMemberId(null);
        setPin('');
        setIsVerifying(false);
        setRememberMe(false);
        setParentSharedDevice(isParentSessionSharedDevice);
    }, [isOpen, isParentSessionSharedDevice]);

    const selectedMemberData = useMemo(
        () => familyMembers.find((member) => member.id === selectedMemberId) || null,
        [familyMembers, selectedMemberId]
    );
    const isParentSelection = selectedMemberData?.role === 'parent';
    const loginButtonDisabled = isVerifying || (Boolean(selectedMemberData?.hasPin || isParentSelection) && !pin);

    const handleMemberSelect = (id: string) => {
        setSelectedMemberId(id);
        setPin('');
        setRememberMe(false);
        setParentSharedDevice(isParentSessionSharedDevice);
    };

    const handlePinSubmit = async (event?: React.FormEvent) => {
        if (event) event.preventDefault();
        if (!selectedMemberId) return;

        const member = familyMembers.find((entry) => entry.id === selectedMemberId);
        if (!member) return;

        setIsVerifying(true);
        try {
            if (member.role === 'parent' && typeof navigator !== 'undefined' && navigator.onLine === false) {
                toast({
                    title: 'Internet required for parent mode',
                    description: 'Parent sign-in needs a server check. Try again when this device is back online.',
                    variant: 'destructive',
                });
                return;
            }

            onClose();
            await manager.signIn({
                familyMemberId: member.id,
                pin: pin || null,
                sharedDevice: member.role === 'parent' ? parentSharedDevice : undefined,
            });

            setRememberedOnThisBrowser(rememberMe);
            toast({ title: `Welcome back, ${member.name}!` });
        } catch (error) {
            console.error('Login error', error);
            const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : '';
            toast({
                title: 'Error logging in',
                description: SIGN_IN_FAILURES[code] ?? (error instanceof Error ? error.message : 'Please try again.'),
                variant: 'destructive',
            });
            setPin('');
        } finally {
            setIsVerifying(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{selectedMemberId ? `Welcome, ${selectedMemberData?.name}` : 'Who are you?'}</DialogTitle>
                    <DialogDescription>
                        {selectedMemberId
                            ? 'Enter your PIN to continue.'
                            : 'Select your profile to log in.'}
                    </DialogDescription>
                </DialogHeader>

                {isLoadingMembers ? (
                    <div className="flex justify-center p-8">
                        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                    </div>
                ) : membersError ? (
                    <div className="space-y-4 py-4">
                        <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{membersError}</p>
                        
                    </div>
                ) : (
                    <div className="py-4">
                        {!selectedMemberId ? (
                            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                                {familyMembers.map((member) => {
                                    const away = awayText(timeOff, member.id, today, today);
                                    return (
                                        <button
                                            key={member.id}
                                            data-testid="person-option"
                                            data-member-id={member.id}
                                            onClick={() => handleMemberSelect(member.id)}
                                            className="flex flex-col items-center rounded-lg p-4 transition-colors hover:bg-muted/50 focus:outline-none focus:ring-2 focus:ring-primary"
                                        >
                                            <Avatar className="mb-2 h-20 w-20 border-2 border-transparent hover:border-primary">
                                                <AvatarImage src={getPhotoUrl(member.photoUrls ?? undefined, '320')} />
                                                <AvatarFallback className="text-xl">{member.name.charAt(0)}</AvatarFallback>
                                            </Avatar>
                                            <span className="text-center text-sm font-medium">{member.name}</span>
                                            <span className="mt-1 text-center text-xs text-muted-foreground">
                                                {member.role === 'parent' ? 'Parent' : member.hasPin ? 'PIN required' : 'Tap to enter'}
                                            </span>
                                            {away ? <span className="mt-0.5 text-center text-xs font-medium">{away}</span> : null}
                                        </button>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="space-y-4">
                                <div className="mb-4 flex justify-center">
                                    <Avatar className="h-24 w-24">
                                        <AvatarImage src={getPhotoUrl(selectedMemberData?.photoUrls ?? undefined, '320')} />
                                        <AvatarFallback className="text-2xl">{selectedMemberData?.name?.charAt(0)}</AvatarFallback>
                                    </Avatar>
                                </div>

                                <form onSubmit={handlePinSubmit} className="space-y-4">
                                    <div className="flex justify-center">
                                        <Input
                                            data-testid="pin-input"
                                            type="password"
                                            inputMode="numeric"
                                            autoFocus
                                            placeholder="Enter PIN"
                                            value={pin}
                                            onChange={(event) => setPin(event.target.value)}
                                            disabled={isVerifying}
                                            className="max-w-[220px] text-center text-lg tracking-[0.4em]"
                                        />
                                    </div>

                                    {isParentSelection ? (
                                        <div className="flex items-start justify-center gap-3 rounded-xl border bg-slate-50 px-4 py-3">
                                            <Checkbox
                                                id="shared-device"
                                                checked={parentSharedDevice}
                                                onCheckedChange={(checked) => setParentSharedDevice(Boolean(checked))}
                                            />
                                            <div className="space-y-1">
                                                <Label htmlFor="shared-device" className="font-semibold">
                                                    Shared device mode
                                                </Label>
                                                <p className="text-xs text-muted-foreground">
                                                    Parent access auto-locks after inactivity when enabled.
                                                </p>
                                            </div>
                                        </div>
                                    ) : null}

                                    <div className="flex items-center justify-between gap-3">
                                        <div className="flex items-center gap-2">
                                            <Checkbox
                                                id="remember-me"
                                                checked={rememberMe}
                                                onCheckedChange={(checked) => setRememberMe(Boolean(checked))}
                                            />
                                            <Label htmlFor="remember-me">Remember me on this browser</Label>
                                        </div>
                                    </div>

                                    <div className="flex justify-between gap-3">
                                        <Button type="button" variant="ghost" onClick={() => setSelectedMemberId(null)} disabled={isVerifying}>
                                            <ArrowLeft className="mr-2 h-4 w-4" />
                                            Back
                                        </Button>
                                        <Button type="submit" data-testid="pin-submit" disabled={loginButtonDisabled}>
                                            {isVerifying ? (
                                                <>
                                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                                    Signing in...
                                                </>
                                            ) : (
                                                'Continue'
                                            )}
                                        </Button>
                                    </div>
                                </form>
                            </div>
                        )}
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
