'use client';

// The old app's menu at the top right: who is signed in, and switching, signing in and out. It is the session's. With
// nobody signed in it has the family's names, so that someone can be picked to check off chores from any page.

import React from 'react';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Check, LogIn, LogOut, User } from 'lucide-react';
import { useCurrentMember, useSession } from '@/components/sync/session';
import { getPhotoUrl } from '@/lib/photo-urls';
import { cn } from '@/lib/utils';
import { useCheckingOff, WHO_IS_CHECKING_OFF } from './CheckingOff';
import { NameFace, nameClass } from './Names';

export function UserMenu() {
    const currentUser = useCurrentMember();
    const { manager, principal, steppedIn, marker, snapshot } = useSession();
    const { members, names, askToLogIn } = useCheckingOff();
    const isParentMode = principal.type === 'parent';
    const shown = currentUser ?? marker;
    const markerName = marker ? names.get(marker.id) ?? marker.name : '';

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="ghost"
                    className={cn('relative h-10 w-10 rounded-full', marker && 'ring-2 ring-green-500 ring-offset-2')}
                    aria-label={currentUser ? 'Open user menu' : marker ? `${markerName} is checking off chores. Open login menu` : 'Open login menu'}
                    data-testid="person-button"
                    data-member-name={currentUser?.name ?? ''}
                    data-marker-name={marker?.name ?? ''}
                >
                    <Avatar className="h-9 w-9 border">
                        <AvatarImage src={getPhotoUrl(shown?.photoUrls ?? undefined, '64')} />
                        <AvatarFallback>{shown ? shown.name.charAt(0) : <User className="h-5 w-5" />}</AvatarFallback>
                    </Avatar>
                </Button>
            </DropdownMenuTrigger>
            {currentUser ? (
                <DropdownMenuContent className="w-56" align="end" forceMount>
                    <DropdownMenuLabel className="font-normal">
                        <div className="flex flex-col space-y-1">
                            <p className="text-sm font-medium leading-none">{currentUser.name}</p>
                            <p className="text-xs leading-none text-muted-foreground capitalize">{currentUser.role || 'Family Member'}</p>
                            {isParentMode && <p className="text-xs leading-none text-amber-600">Parent mode{steppedIn ? ' (shared device)' : ''}</p>}
                            {snapshot.ends && (
                                <p className="text-[11px] leading-none text-muted-foreground">Auto-expires after {Math.round(snapshot.ends.idleMs / 60000)} min idle</p>
                            )}
                        </div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => askToLogIn({ who: null })} data-testid="switch-user">
                        <User className="mr-2 h-4 w-4" />
                        <span>Switch User</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => void manager.signOut()} data-testid="sign-out">
                        <LogOut className="mr-2 h-4 w-4" />
                        <span>Log out</span>
                    </DropdownMenuItem>
                </DropdownMenuContent>
            ) : (
                <DropdownMenuContent className="w-[min(20rem,calc(100vw-1.5rem))]" align="end" collisionPadding={12} forceMount>
                    <DropdownMenuLabel className="font-normal">
                        {marker ? (
                            <p className="text-sm font-medium">{markerName} is checking off chores</p>
                        ) : (
                            <>
                                <p className="text-sm font-medium">Shared screen</p>
                                <p className="text-xs text-muted-foreground">Nobody is logged in</p>
                                {members.length ? <p className="pt-2 text-sm">{WHO_IS_CHECKING_OFF}</p> : null}
                            </>
                        )}
                    </DropdownMenuLabel>
                    {members.length ? (
                        <DropdownMenuPrimitive.RadioGroup
                            aria-label={WHO_IS_CHECKING_OFF}
                            value={marker?.id ?? ''}
                            onValueChange={(id) => manager.pick(id)}
                            className="flex flex-wrap gap-2 px-2 py-1.5"
                        >
                            {members.map((member) => (
                                <DropdownMenuPrimitive.RadioItem key={member.id} value={member.id} data-member-id={member.id} className={nameClass({ picked: member.id === marker?.id })}>
                                    <NameFace member={member} name={names.get(member.id) ?? member.name} picked={member.id === marker?.id} />
                                </DropdownMenuPrimitive.RadioItem>
                            ))}
                        </DropdownMenuPrimitive.RadioGroup>
                    ) : null}
                    <DropdownMenuSeparator />
                    {marker ? (
                        <DropdownMenuItem onClick={() => manager.pick(null)}>
                            <Check className="mr-2 h-4 w-4" />
                            <span>Done checking off</span>
                        </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem onClick={() => askToLogIn()} data-testid="log-in">
                        <LogIn className="mr-2 h-4 w-4" />
                        <span>{marker ? `Log in as ${markerName}` : 'Log in'}</span>
                    </DropdownMenuItem>
                </DropdownMenuContent>
            )}
        </DropdownMenu>
    );
}
