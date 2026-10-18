'use client';

import React from 'react';
import RoutineManager from '@/components/sync/routines/RoutineManager';
import { ParentOnly } from '@/components/sync/ParentOnly';

export default function RoutinesPage() {
    return (
        <ParentOnly>
            <RoutineManager />
        </ParentOnly>
    );
}
