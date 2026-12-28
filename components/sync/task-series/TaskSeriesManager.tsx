// components/task-series/TaskSeriesManager.tsx
'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress'; // if you don’t have this, we can inline a div-based bar
import { Checkbox } from '@/components/ui/checkbox';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/ui/use-toast';
import {
    catchUpSeriesSchedule,
    duplicateTaskSeries,
    momentDayName,
    pointerToSeries,
    removeTaskSeries,
    seriesOverviews,
    useChores,
    useFamilyMembers,
    useGradeTypes,
    useTaskSeriesWithTasks,
    type SeriesOverview,
    type SeriesStatus,
} from '@/lib/data';
import { formatGradeDisplay } from '@/lib/grade-utils';
import { DiscussedCount } from '@/components/sync/things/DiscussThis';
import { useFamilyDay } from '@/components/sync/useFamilyDay';

const TaskSeriesManager: React.FC = () => {
    const router = useRouter();
    const { toast } = useToast();
    const [statusFilter, setStatusFilter] = useState<SeriesStatus | 'all'>('all');

    // Selection State
    const [selectedSeriesIds, setSelectedSeriesIds] = useState<Set<string>>(new Set());
    const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);

    // Deletion State
    const [seriesToDelete, setSeriesToDelete] = useState<string[] | null>(null); // Array of IDs to delete
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

    const seriesQuery = useTaskSeriesWithTasks();
    const choreQuery = useChores();
    const memberQuery = useFamilyMembers();
    const gradeTypeQuery = useGradeTypes();
    const isLoading = seriesQuery.isLoading || choreQuery.isLoading || memberQuery.isLoading;
    const error = seriesQuery.error || choreQuery.error || memberQuery.error;
    const gradeTypes = gradeTypeQuery.data;

    const { today } = useFamilyDay();
    const overviews = useMemo(
        () => seriesOverviews(seriesQuery.data, { chores: choreQuery.data, members: memberQuery.data, gradeTypes, today }),
        [seriesQuery.data, choreQuery.data, memberQuery.data, gradeTypes, today]
    );

    const filteredSeries = statusFilter === 'all' ? overviews : overviews.filter((s) => s.status === statusFilter);

    // --- Selection Handlers ---

    const handleSelectAll = () => {
        if (selectedSeriesIds.size === filteredSeries.length) {
            setSelectedSeriesIds(new Set());
        } else {
            setSelectedSeriesIds(new Set(filteredSeries.map((s) => s.series.id)));
        }
    };

    const handleSelect = (id: string, event: React.MouseEvent) => {
        event.stopPropagation(); // Prevent card click

        const newSelected = new Set(selectedSeriesIds);

        // Handle Shift+Click
        if (event.shiftKey && lastSelectedId) {
            const lastIndex = filteredSeries.findIndex((s) => s.series.id === lastSelectedId);
            const currentIndex = filteredSeries.findIndex((s) => s.series.id === id);

            if (lastIndex !== -1 && currentIndex !== -1) {
                const start = Math.min(lastIndex, currentIndex);
                const end = Math.max(lastIndex, currentIndex);

                for (let i = start; i <= end; i++) {
                    newSelected.add(filteredSeries[i].series.id);
                }
            }
        } else {
            // Normal Toggle
            if (newSelected.has(id)) {
                newSelected.delete(id);
            } else {
                newSelected.add(id);
            }
        }

        setLastSelectedId(id);
        setSelectedSeriesIds(newSelected);
    };

    // --- Deletion Logic ---

    const promptDeleteSingle = (id: string, event: React.MouseEvent) => {
        event.stopPropagation();
        setSeriesToDelete([id]);
        setIsDeleteDialogOpen(true);
    };

    const promptDeleteSelected = () => {
        setSeriesToDelete(Array.from(selectedSeriesIds));
        setIsDeleteDialogOpen(true);
    };

    const performDelete = async () => {
        if (!seriesToDelete || seriesToDelete.length === 0) return;

        try {
            // Each series goes with its tasks and everything on them. Linked family members and chores stay.
            await removeTaskSeries(seriesToDelete);
            toast({
                title: 'Deleted',
                description: `Successfully deleted ${seriesToDelete.length} task series.`,
            });
            // Clear selection if successful
            setSelectedSeriesIds(new Set());
            setSeriesToDelete(null);
        } catch (err) {
            console.error('Delete failed', err);
            toast({
                title: 'Error',
                description: 'Failed to delete task series.',
                variant: 'destructive',
            });
        } finally {
            setIsDeleteDialogOpen(false);
        }
    };

    const handleOpenSeries = (id: string) => {
        router.push(`/task-series/${id}`);
    };

    const handleCatchUp = async (item: SeriesOverview, e: React.MouseEvent) => {
        e.stopPropagation();
        if (!item.projectedEnd) return;

        try {
            await catchUpSeriesSchedule(item.series.id, { newPlannedEndDate: item.projectedEnd, currentDayBreakCount: item.totalBlocks, choreId: item.chore?.id || null });
            toast({ title: 'Schedule caught up', description: 'Planned end date updated to match current progress.' });
        } catch (error) {
            console.error('Schedule catch-up failed', error);
            toast({
                title: 'Could not catch up schedule',
                description: 'The planned end date was not changed. Please try again.',
                variant: 'destructive',
            });
        }
    };

    const handleNewSeries = () => {
        router.push('/task-series/new');
    };

    const renderStatusBadge = (status: SeriesStatus) => {
        switch (status) {
            case 'draft':
                return <Badge variant="outline">Draft</Badge>;
            case 'pending':
                return <Badge className="bg-amber-100 text-amber-800">Pending</Badge>;
            case 'in_progress':
                return <Badge className="bg-blue-100 text-blue-800">In Progress</Badge>;
            case 'archived':
                return <Badge className="bg-emerald-100 text-emerald-800">Archived</Badge>;
        }
    };

    const handleDuplicate = async (seriesWithMeta: SeriesOverview, e: React.MouseEvent) => {
        e.stopPropagation(); // don't trigger open-on-card-click

        try {
            // The copy is made on the device with its tasks, their headings, responses and files.
            const newSeriesId = await duplicateTaskSeries(seriesWithMeta.series.id);
            toast({ title: 'Task series duplicated' });

            router.push(`/task-series/${newSeriesId}`);
        } catch (err) {
            console.error('Duplicate failed', err);
            toast({
                title: 'Could not duplicate series',
                variant: 'destructive',
            });
        }
    };

    return (
        <div className="max-w-6xl mx-auto p-6 space-y-6">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                    <h1 className="text-2xl font-bold">Task Series</h1>
                    {selectedSeriesIds.size > 0 && (
                        <div className="flex items-center gap-2 bg-muted/50 px-3 py-1.5 rounded-md border animate-in fade-in slide-in-from-left-2 duration-200">
                            <span className="text-sm font-medium">{selectedSeriesIds.size} selected</span>
                            <Button size="sm" variant="destructive" onClick={promptDeleteSelected} className="h-7 px-2 text-xs">
                                <Trash2 className="h-3 w-3 mr-1.5" />
                                Delete
                            </Button>
                        </div>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    <Button variant="outline" onClick={() => router.push('/task-series/review')}>
                        View Task Bins
                    </Button>
                    <Button onClick={handleNewSeries}>New Task Series</Button>
                </div>
            </div>

            {/* Status Filters & Bulk Select Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap gap-2">
                    {(['all', 'draft', 'pending', 'in_progress', 'archived'] as const).map((s) => (
                        <button
                            key={s}
                            onClick={() => setStatusFilter(s)}
                            className={cn(
                                'px-3 py-1 rounded-full text-xs font-medium border',
                                statusFilter === s ? 'bg-primary text-primary-foreground border-primary' : 'bg-background text-foreground border-border'
                            )}
                        >
                            {s === 'all' ? 'All' : s === 'in_progress' ? 'In Progress' : s.charAt(0).toUpperCase() + s.slice(1)}
                        </button>
                    ))}
                </div>

                {filteredSeries.length > 0 && (
                    <div className="flex items-center gap-2">
                        <Checkbox
                            id="select-all"
                            checked={selectedSeriesIds.size === filteredSeries.length && filteredSeries.length > 0}
                            onCheckedChange={handleSelectAll}
                        />
                        <label htmlFor="select-all" className="text-sm text-muted-foreground select-none cursor-pointer">
                            Select All
                        </label>
                    </div>
                )}
            </div>

            {/* List */}
            {isLoading ? (
                <div className="text-sm text-muted-foreground">Loading task series...</div>
            ) : error ? (
                <div className="text-sm text-destructive">Could not load task series: {error.message}</div>
            ) : filteredSeries.length === 0 ? (
                <div className="text-sm text-muted-foreground">No task series yet. Click &ldquo;New Task Series&rdquo; to create one.</div>
            ) : (
                <div className="space-y-3">
                    {filteredSeries.map((item) => {
                        const { series: s, member, chore, status, totalTasks, completedTasks, totalBlocks, completedBlocks, drift, pullForwardCount, grade } = item;
                        const progress = totalTasks > 0 ? (completedTasks / totalTasks) * 100 : 0;
                        const blockProgress = totalBlocks > 0 ? (completedBlocks / totalBlocks) * 100 : 0;
                        const isSelected = selectedSeriesIds.has(s.id);

                        return (
                            <div
                                key={s.id}
                                className={cn(
                                    'border rounded-lg bg-card p-4 hover:bg-accent/30 cursor-pointer transition-colors flex flex-col md:flex-row md:items-center md:justify-between gap-3 relative group',
                                    isSelected && 'bg-accent/40 border-primary/50'
                                )}
                                onClick={() => handleOpenSeries(s.id)}
                            >
                                {/* Checkbox Overlay/Area */}
                                <div
                                    className="absolute top-4 left-4 z-10"
                                    onClick={(e) => handleSelect(s.id, e)} // Handle select logic
                                >
                                    <Checkbox checked={isSelected} />
                                </div>

                                <div className="space-y-1 pl-8">
                                    {' '}
                                    {/* Add padding left for checkbox */}
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h2 className="text-base font-semibold">{s.name || 'Untitled series'}</h2>
                                        <DiscussedCount pointer={pointerToSeries(s)} />
                                        {renderStatusBadge(status)}
                                        {drift.status !== 'on_target' && (
                                            <Badge className={cn(
                                                drift.status === 'ahead' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'
                                            )}>
                                                {drift.label}
                                            </Badge>
                                        )}
                                        {drift.status === 'on_target' && status === 'in_progress' && totalBlocks > 0 && (
                                            <Badge className="bg-emerald-100 text-emerald-800">On target</Badge>
                                        )}
                                        {pullForwardCount > 0 && (
                                            <Badge variant="outline" className="text-xs">
                                                {pullForwardCount} pulled fwd
                                            </Badge>
                                        )}
                                    </div>
                                    {s.description && <p className="text-sm text-muted-foreground line-clamp-2">{s.description}</p>}
                                    <div className="flex flex-wrap gap-3 text-xs text-muted-foreground mt-1">
                                        {member && <span>Assignee: {member.name}</span>}
                                        {chore && <span>Activity: {chore.title}</span>}
                                        {s.updatedAt && <span>Updated: {momentDayName(s.updatedAt, 'short')}</span>}
                                    </div>
                                </div>

                                <div className="w-full md:w-72 flex flex-col items-stretch gap-2 pl-8 md:pl-0">
                                    <div className="flex justify-between text-xs text-muted-foreground">
                                        <span>Tasks</span>
                                        {totalTasks > 0 ? (
                                            <span>
                                                {completedTasks}/{totalTasks}
                                            </span>
                                        ) : (
                                            <span>No tasks yet</span>
                                        )}
                                    </div>
                                    <Progress value={progress} className="h-1.5" />

                                    {totalBlocks > 0 && (
                                        <>
                                            <div className="flex justify-between text-xs text-muted-foreground">
                                                <span>Days</span>
                                                <span>{completedBlocks}/{totalBlocks}</span>
                                            </div>
                                            <Progress value={blockProgress} className="h-1.5" />
                                        </>
                                    )}

                                    {grade && grade.gradedCount > 0 && (
                                        <div className="flex justify-between items-center text-xs text-muted-foreground">
                                            <span>Grade</span>
                                            <span className="font-semibold text-emerald-700">
                                                {grade.gradeType
                                                    ? formatGradeDisplay(grade.average, grade.gradeType)
                                                    : grade.average.toFixed(1)}
                                                <span className="ml-1 font-normal text-slate-500">
                                                    ({grade.gradedCount}/{grade.totalGradable} graded)
                                                </span>
                                            </span>
                                        </div>
                                    )}

                                    <div className="flex justify-end gap-2 pt-2 md:pt-0">
                                        {drift.status === 'behind' && (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                className="text-xs"
                                                onClick={(e) => handleCatchUp(item, e)}
                                            >
                                                Catch up
                                            </Button>
                                        )}
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            aria-label={`Delete ${s.name}`}
                                            onClick={(e) => promptDeleteSingle(s.id, e)}
                                            className="text-muted-foreground hover:text-destructive"
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                        <Button size="sm" variant="outline" onClick={(e) => handleDuplicate(item, e)}>
                                            Duplicate
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Delete Confirmation Dialog */}
            <AlertDialog
                open={isDeleteDialogOpen}
                onOpenChange={(open) => {
                    setIsDeleteDialogOpen(open);
                    if (!open) setSeriesToDelete(null);
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                        <AlertDialogDescription>
                            {seriesToDelete && seriesToDelete.length > 1
                                ? `This will permanently delete ${seriesToDelete.length} task series and all associated tasks.`
                                : `This will permanently delete "${
                                      overviews.find(({ series }) => series.id === seriesToDelete?.[0])?.series.name || 'this series'
                                  }" and all its tasks.`}
                            <br />
                            <br />
                            Linked family members and scheduled activities will not be deleted, just unlinked.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={performDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
};

export default TaskSeriesManager;
