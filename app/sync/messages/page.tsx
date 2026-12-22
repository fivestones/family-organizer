'use client';

import React from 'react';
import { LogInFirst } from '@/components/sync/auth/LogInFirst';
import FamilyMessagesPage from '@/components/sync/messages/FamilyMessagesPage';

export default function MessagesPage() {
    return (
        <LogInFirst title="Messages" why="see your messages">
            <FamilyMessagesPage />
        </LogInFirst>
    );
}
