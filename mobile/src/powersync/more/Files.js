import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Text, TextInput, View } from 'react-native';
import { askServer } from '../../../../packages/data/src/powersync/server';
import { AttachmentPreviewModal } from '../../components/AttachmentPreviewModal';
import { momentName } from '../../lib/data';
import { useSession } from '../session';
import { Button, Choice } from '../tasks/pieces';
import { describeFile, sizeInWords } from './file-names';
import { MorePage, Notice, ParentOnly, useMoreStyles } from './pieces';

// Everything uploaded to the household's storage, the newest first, to open. The server is asked for it: a phone keeps
// no list of its own.

const NAME = 'Files';

export function Files() {
  return (
    <ParentOnly title={NAME} why="Log in as a parent to see everything the family has uploaded.">
      <Uploads />
    </ParentOnly>
  );
}

const newestFirst = (left, right) => new Date(right.lastModified ?? 0) - new Date(left.lastModified ?? 0);

function Uploads() {
  const { colors, styles } = useMoreStyles();
  const { snapshot } = useSession();
  const { device } = snapshot;
  const [files, setFiles] = useState(null);
  const [isLoading, setLoading] = useState(true);
  const [problem, setProblem] = useState('');
  const [search, setSearch] = useState('');
  const [withPhotos, setWithPhotos] = useState(false);
  const [opened, setOpened] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setProblem('');
    try {
      const answer = await askServer(device, '/api/mobile/files');
      setFiles(answer.files.map((file) => ({ ...file, ...describeFile(file.key) })).sort(newestFirst));
    } catch (error) {
      setProblem(error?.message || 'Try again in a moment.');
    } finally {
      setLoading(false);
    }
  }, [device]);
  useEffect(() => void load(), [load]);

  const photoCount = files?.filter(({ isPhoto }) => isPhoto).length ?? 0;
  const shown = useMemo(() => {
    const words = search.trim().toLowerCase();
    return (files ?? []).filter((file) => (withPhotos || !file.isPhoto) && (!words || file.name.toLowerCase().includes(words)));
  }, [files, search, withPhotos]);

  const top = (
    <View style={styles.content}>
      <TextInput
        testID="files-search"
        accessibilityLabel="Search files"
        placeholder="Search by name"
        placeholderTextColor={colors.inkMuted}
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        value={search}
        onChangeText={setSearch}
        style={styles.input}
      />
      {photoCount > 0 ? (
        <View style={styles.line}>
          <Choice label="Uploads" chosen={!withPhotos} onPress={() => setWithPhotos(false)} />
          <Choice label={`With profile photos (${photoCount})`} chosen={withPhotos} onPress={() => setWithPhotos(true)} />
        </View>
      ) : null}
      {problem ? <Notice title="Could not load the files">{problem}</Notice> : null}
      {!files && isLoading ? <Notice title="Loading files…" /> : null}
      {files && shown.length === 0 ? (
        <Notice title={search.trim() ? 'No file has that in its name' : 'No uploaded files yet'}>{search.trim() ? null : 'Files added to tasks and messages, and those uploaded on the web, are listed here.'}</Notice>
      ) : null}
    </View>
  );

  return (
    <MorePage
      title={NAME}
      subtitle="Everything the family has uploaded, the newest first."
      chips={files ? [{ label: shown.length === 1 ? '1 file' : `${shown.length} files`, tone: 'accent' }] : []}
      action={<Button label={isLoading ? 'Refreshing…' : 'Refresh'} disabled={isLoading} onPress={() => void load()} />}
    >
      <FlatList
        data={shown}
        keyExtractor={({ key }) => key}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={top}
        contentContainerStyle={{ gap: 10, paddingBottom: 24 }}
        renderItem={({ item }) => (
          <View testID={`file-${item.key}`} style={[styles.card, styles.cardTop, { alignItems: 'center' }]}>
            <View style={styles.copy}>
              <Text style={styles.cardTitle} numberOfLines={2}>{item.name}</Text>
              <Text style={styles.meta}>{sizeInWords(item.size)}{item.lastModified ? ` • ${momentName(item.lastModified, 'short')}` : ''}</Text>
            </View>
            <Button label="Open" accessibilityLabel={`Open ${item.name}`} onPress={() => setOpened({ name: item.name, url: item.key })} />
          </View>
        )}
      />
      <AttachmentPreviewModal attachment={opened} visible={Boolean(opened)} onClose={() => setOpened(null)} />
    </MorePage>
  );
}
