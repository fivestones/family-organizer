'use client';

// The old app's sign-in dialog. Who is in the family comes from the device, which every session is sent; signing
// in is the session manager's, which asks the server.
//
// It starts from everyone's faces, or from one person when it is known who is asking: whoever is picked to check off
// chores, and what they tapped that needs more than that.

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
import { membersOnLogin, useFamilyMembers, useTimeOff, type FamilyMember } from '@/lib/data';
import { shortNames } from '../family/short-names';
import { awayText } from '@/components/sync/chores/time-off-text';
import { useFamilyDay } from '@/components/sync/useFamilyDay';
import { getPhotoUrl } from '@/lib/photo-urls';

interface LoginModalProps {
    isOpen: boolean;
    onClose: () => void;
    /** Whom to ask. Left out, everyone is shown. */
    who?: FamilyMember | null;
    /** What they are asked for, after "log in to". */
    why?: string;
    /** What to go on with once they are in. */
    onLoggedIn?: () => void | Promise<void>;
}

/** What the server's refusals mean, in words; anything else is shown as the server said it. */
const SIGN_IN_FAILURES: Record<string, string> = {
    incorrect_pin: 'That PIN is not right.',
    pin_required: 'Enter the PIN.',
    member_not_found: 'That person is no longer in the family.',
};

export function LoginModal({ isOpen, onClose, who = null, why, onLoggedIn }: LoginModalProps) {
    const { toast } = useToast();
    const { manager, snapshot } = useSession();
    const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
    const [pin, setPin] = useState('');
    const [isVerifying, setIsVerifying] = useState(false);
    const [rememberMe, setRememberMe] = useState(false);
    const { data: familyMembers, isLoading: isLoadingMembers, error: membersReadError } = useFamilyMembers();
    const membersError = membersReadError?.message ?? '';
    const { today } = useFamilyDay();
    const { data: timeOff } = useTimeOff({ enabled: isOpen });
    const listed = useMemo(() => membersOnLogin(familyMembers), [familyMembers]);
    const names = useMemo(() => shortNames(familyMembers), [familyMembers]);
    // Whose device this is already. They are still remembered on it unless they say otherwise.
    const rememberedId = snapshot.restsOn?.familyMemberId ?? null;
    const askedId = who?.id ?? null;

    useEffect(() => {
        if (!isOpen) return;
        setSelectedMemberId(askedId);
        setPin('');
        setIsVerifying(false);
        setRememberMe(askedId !== null && askedId === rememberedId);
    }, [isOpen, askedId, rememberedId]);

    // Whoever is picked most likely logs in, so what a browser needs time for is done while they type.
    const pickedRole = familyMembers.find((member) => member.id === selectedMemberId)?.role;
    useEffect(() => {
        if (isOpen && selectedMemberId && pickedRole) manager.prepare({ type: pickedRole === 'parent' ? 'parent' : 'kid', familyMemberId: selectedMemberId });
    }, [isOpen, manager, pickedRole, selectedMemberId]);

    const selectedMemberData = useMemo(
        () => familyMembers.find((member) => member.id === selectedMemberId) || null,
        [familyMembers, selectedMemberId]
    );
    const needsPin = Boolean(selectedMemberData?.hasPin || selectedMemberData?.role === 'parent');
    const loginButtonDisabled = isVerifying || (needsPin && !pin);
    const selectedName = (selectedMemberId && names.get(selectedMemberId)) || '';
    // Whoever was asked for by name can say it is someone else. After that it is the list's.
    const isAsked = selectedMemberId !== null && selectedMemberId === askedId;

    const handleMemberSelect = (id: string) => {
        setSelectedMemberId(id);
        setPin('');
        setRememberMe(id === rememberedId);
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

            // The dialog stays until they are in, or until they have the PIN right.
            await manager.signIn({ familyMemberId: member.id, pin: pin || null, remember: rememberMe });
            onClose();

            toast({ title: `Welcome back, ${member.name}!` });
            await onLoggedIn?.();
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
                    <DialogTitle>
                        {!selectedMemberId ? 'Who are you?' : !isAsked ? `Welcome, ${selectedName}` : why ? `${selectedName}, log in to ${why}` : `Log in as ${selectedName}`}
                    </DialogTitle>
                    <DialogDescription>
                        {!selectedMemberId ? 'Select your profile to log in.' : needsPin ? 'Enter your PIN to continue.' : 'No PIN needed.'}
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
                                {listed.map((member) => {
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
                                    {needsPin ? (
                                        <div className="flex justify-center">
                                            <Input
                                                data-testid="pin-input"
                                                type="password"
                                                inputMode="numeric"
                                                autoFocus
                                                aria-label="PIN"
                                                placeholder="Enter PIN"
                                                value={pin}
                                                onChange={(event) => setPin(event.target.value)}
                                                readOnly={isVerifying}
                                                className="max-w-[220px] text-center text-lg tracking-[0.4em]"
                                            />
                                        </div>
                                    ) : null}

                                    <div className="flex items-start gap-3 rounded-xl border bg-slate-50 px-4 py-3">
                                        <Checkbox
                                            id="remember-me"
                                            className="mt-0.5"
                                            checked={rememberMe}
                                            aria-describedby="remember-me-help"
                                            onCheckedChange={(checked) => setRememberMe(Boolean(checked))}
                                        />
                                        <div className="space-y-1">
                                            <Label htmlFor="remember-me" className="font-semibold">
                                                Remember me on this device
                                            </Label>
                                            <p id="remember-me-help" className="text-xs text-muted-foreground">
                                                Leave this off on a device you share.
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap justify-between gap-3">
                                        <Button type="button" variant="ghost" onClick={() => setSelectedMemberId(null)} disabled={isVerifying}>
                                            {isAsked ? (
                                                `Not ${selectedName}?`
                                            ) : (
                                                <>
                                                    <ArrowLeft className="mr-2 h-4 w-4" />
                                                    Back
                                                </>
                                            )}
                                        </Button>
                                        <Button type="submit" data-testid="pin-submit" disabled={loginButtonDisabled}>
                                            {isVerifying ? (
                                                <>
                                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                                    Signing in...
                                                </>
                                            ) : (
                                                `Continue as ${selectedName}`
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
