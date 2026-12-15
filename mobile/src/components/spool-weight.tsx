import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { Button, Chips, ErrorText, Field, Muted } from '@/components/ui';
import { Colors, Radius } from '@/constants/theme';
import { num, weight } from '@/lib/format';
import { imageUrl, supabase, uploadProductImage } from '@/lib/supabase';
import type { SpoolModel } from '@/lib/types';
import { useData } from '@/store/data';

/** The photo of a saved spool (a path in the products bucket, or a full URL). */
const spoolPhoto = (spool: SpoolModel) => (spool.image_url?.startsWith('http') ? spool.image_url : imageUrl(spool.image_url));

/**
 * "Lo pesé con carrete": when filament is weighed on its spool, the empty spool's weight is taken off. The spool is
 * one saved for the brand (with a photo to recognize it) or a weight typed once and not saved. `onTare` gets the grams
 * to take off (0 when weighed without spool).
 */
export function SpoolWeight({ brand, onTare }: { brand: string; onTare: (grams: number) => void }) {
  const { spoolModels, shop, reload } = useData();
  const [on, setOn] = useState(false);
  const [chosen, setChosen] = useState('');
  const [manual, setManual] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [grams, setGrams] = useState('');
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const key = brand.trim().toLowerCase();
  // The brand's spools first, then the others.
  const spools = [...spoolModels.filter((spool) => spool.brand.trim().toLowerCase() === key), ...spoolModels.filter((spool) => spool.brand.trim().toLowerCase() !== key)];

  function pick(id: string, typed = manual) {
    setChosen(id);
    if (id === 'manual') return onTare(Math.max(num(typed), 0));
    onTare(Number(spoolModels.find((spool) => spool.id === id)?.weight_g ?? 0));
  }

  function toggle(value: 'no' | 'yes') {
    const checked = value === 'yes';
    setOn(checked);
    if (!checked) return onTare(0);
    const first = spools.find((spool) => spool.brand.trim().toLowerCase() === key);
    pick(first ? first.id : 'manual');
  }

  async function pickPhoto() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
    if (!result.canceled) setPhoto(result.assets[0]);
  }

  async function saveSpool() {
    if (!(num(grams) > 0 && num(grams) < 5000)) return setError('Escribe cuánto pesa el carrete vacío, en gramos.');
    if (!shop) return setError('Todavía no carga tu taller.');
    setBusy(true);
    setError('');
    let path: string | null = null;
    if (photo) {
      const upload = await uploadProductImage(shop.shop_id, photo.uri, photo.mimeType);
      if (upload.error) {
        setBusy(false);
        return setError(`No se pudo subir la foto: ${upload.error.message}`);
      }
      path = upload.path;
    }
    const { data, error: failed } = await supabase
      .from('spool_models')
      .insert({ brand: brand.trim(), name: name.trim() || `Carrete ${brand.trim()}`.trim(), weight_g: num(grams), image_url: path })
      .select('id')
      .single();
    setBusy(false);
    if (failed) return setError(failed.message.includes('spool_models') ? 'Falta correr el SQL «carretes» en Supabase.' : failed.message);
    await reload();
    setAdding(false);
    setName('');
    setGrams('');
    setPhoto(null);
    setChosen(data.id);
    onTare(num(grams));
  }

  /** Puts or changes the photo of a saved spool, to tell it apart. */
  async function setSpoolPhoto(spool: SpoolModel) {
    if (!shop) return;
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
    if (result.canceled) return;
    setBusy(true);
    setError('');
    const upload = await uploadProductImage(shop.shop_id, result.assets[0].uri, result.assets[0].mimeType);
    if (upload.error) {
      setBusy(false);
      return setError(`No se pudo subir la foto: ${upload.error.message}`);
    }
    const { error: failed } = await supabase.from('spool_models').update({ image_url: upload.path }).eq('id', spool.id);
    setBusy(false);
    if (failed) return setError(failed.message);
    await reload();
  }

  function spoolActions(spool: SpoolModel) {
    Alert.alert(spool.name, '¿Qué quieres hacer con este carrete?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: spoolPhoto(spool) ? 'Cambiar foto' : 'Agregar foto', onPress: () => setSpoolPhoto(spool) },
      { text: 'Borrar', style: 'destructive', onPress: () => removeSpool(spool) },
    ]);
  }

  function removeSpool(spool: SpoolModel) {
    Alert.alert('Borrar carrete', `¿Borrar «${spool.name}»?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          const { error: failed } = await supabase.from('spool_models').delete().eq('id', spool.id);
          if (failed) return setError(failed.message);
          if (chosen === spool.id) pick('manual');
          await reload();
        },
      },
    ]);
  }

  const box = (selected: boolean) => ({
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    padding: 8,
    borderRadius: Radius.small,
    borderWidth: 1,
    borderColor: selected ? Colors.accent : Colors.border,
  });

  return (
    <View style={{ gap: 8 }}>
      <Chips
        label="¿Lo pesaste con carrete?"
        options={[
          { value: 'no', label: 'Sin carrete' },
          { value: 'yes', label: 'Con carrete' },
        ]}
        value={on ? 'yes' : 'no'}
        onChange={toggle}
      />
      {on && (
        <>
          {spools.map((spool) => (
            <Pressable key={spool.id} style={box(chosen === spool.id)} onPress={() => pick(spool.id)} onLongPress={() => spoolActions(spool)}>
              {spoolPhoto(spool) ? (
                <Image source={{ uri: spoolPhoto(spool)! }} style={{ width: 48, height: 48, borderRadius: 8, backgroundColor: '#fff' }} contentFit="contain" />
              ) : (
                <View style={{ width: 48, height: 48, borderRadius: 8, backgroundColor: Colors.border }} />
              )}
              <View style={{ flex: 1 }}>
                <Text style={{ color: Colors.text, fontWeight: '600' }}>{spool.name}</Text>
                <Muted>{`${spool.brand || 'Sin marca'} · pesa ${weight(Number(spool.weight_g))}`}</Muted>
              </View>
            </Pressable>
          ))}
          {spools.length > 0 && <Muted>Mantén presionado un carrete para ponerle foto o borrarlo.</Muted>}
          <Pressable style={[box(chosen === 'manual'), { flexDirection: 'column', alignItems: 'stretch' }]} onPress={() => pick('manual')}>
            <Field
              label="Otro: lo que pesa el carrete (no se guarda)"
              unit="g"
              numeric
              value={manual}
              onFocus={() => pick('manual')}
              onChangeText={(text) => {
                setManual(text);
                pick('manual', text);
              }}
            />
          </Pressable>
          {!adding ? (
            <Button variant="secondary" label={`+ Guardar un carrete de ${brand || 'esta marca'}`} onPress={() => setAdding(true)} />
          ) : (
            <View style={{ gap: 8, padding: 8, borderRadius: Radius.small, borderWidth: 1, borderColor: Colors.border }}>
              <Muted>{`Pesa el carrete vacío y tómale una foto: así lo reconoces la próxima vez. Sirve para todos los filamentos de ${brand || 'esta marca'}.`}</Muted>
              <Field label="Nombre" value={name} onChangeText={setName} placeholder={`Carrete ${brand}`.trim()} />
              <Field label="Peso del carrete vacío" unit="g" numeric value={grams} onChangeText={setGrams} placeholder="130" />
              {photo && <Image source={{ uri: photo.uri }} style={{ width: 96, height: 96, borderRadius: 8 }} contentFit="cover" />}
              <Button variant="secondary" icon="camera-outline" label={photo ? 'Cambiar foto' : 'Foto del carrete'} onPress={pickPhoto} />
              <Button label="Guardar carrete" onPress={saveSpool} loading={busy} />
              <Button variant="secondary" label="Cancelar" onPress={() => setAdding(false)} />
            </View>
          )}
        </>
      )}
      <ErrorText>{error}</ErrorText>
    </View>
  );
}
