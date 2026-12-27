import React, { useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePhotoUri } from '../../hooks/usePhotoUri';
import { ANY_WAY_UP } from '../turning';

const CLOSEST = 4;

/** One photo, as large as the screen. Two fingers bring it closer. */
function Photo({ file, width, height }) {
  const uri = usePhotoUri(file.url);
  return (
    <ScrollView
      style={{ width, height }}
      contentContainerStyle={{ width, height }}
      maximumZoomScale={CLOSEST}
      minimumZoomScale={1}
      centerContent
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
    >
      {uri ? (
        <Image accessibilityLabel={file.name} source={{ uri }} placeholder={file.blurhash ? { blurhash: file.blurhash } : undefined} contentFit="contain" placeholderContentFit="contain" style={{ width, height }} />
      ) : (
        <View style={[{ width, height }, styles.center]}><ActivityIndicator color="#FFFFFF" /></View>
      )}
    </ScrollView>
  );
}

/** A message's photos over the whole screen, opened at one of them. */
export function PhotoViewer({ files, index, onClose }) {
  const { width, height } = useWindowDimensions();
  const { top, left, right } = useSafeAreaInsets();
  const [at, setAt] = useState(index);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} supportedOrientations={ANY_WAY_UP}>
      <StatusBar style="light" />
      <View style={styles.back}>
        <FlatList
          testID="photos"
          // Turned on its side, every photo has another width, and it starts from the one that was there.
          key={width}
          data={files}
          horizontal
          pagingEnabled
          initialScrollIndex={at}
          getItemLayout={(_, place) => ({ length: width, offset: width * place, index: place })}
          keyExtractor={({ id }) => id}
          renderItem={({ item }) => <Photo file={item} width={width} height={height} />}
          onMomentumScrollEnd={({ nativeEvent }) => setAt(Math.round(nativeEvent.contentOffset.x / width))}
          showsHorizontalScrollIndicator={false}
        />
        <View style={[styles.top, { paddingTop: top + 6, paddingLeft: left + 8, paddingRight: right + 16 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close the photo" style={styles.close} onPress={onClose}>
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </Pressable>
          <Text style={styles.name} numberOfLines={1}>{files[at]?.name}</Text>
          {files.length > 1 ? <Text style={styles.count}>{`${at + 1} of ${files.length}`}</Text> : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  back: { flex: 1, backgroundColor: '#000000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 8, backgroundColor: 'rgba(0,0,0,0.45)' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1, color: '#FFFFFF', fontSize: 15 },
  count: { color: '#FFFFFF', fontSize: 14, fontVariant: ['tabular-nums'] },
});
