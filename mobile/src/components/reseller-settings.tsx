import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Chips, ErrorText, Field, Heading, Muted } from '@/components/ui';
import { cleanTiers, resellerMode, tierRange } from '@/lib/costs';
import { field, money, num } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { ResellerMode, ResellerTier } from '@/lib/types';
import { useData, useSave } from '@/store/data';

type TierRow = { upTo: string; pct: string };
/** Example ranges, to start from when there are none saved. */
const START_TIERS: ResellerTier[] = [
  { up_to: 100, pct: 20 },
  { up_to: 500, pct: 15 },
  { up_to: 1000, pct: 10 },
  { up_to: null, pct: 5 },
];
const rowsOf = (tiers: ResellerTier[]): TierRow[] => tiers.map((tier) => ({ upTo: tier.up_to == null ? '' : String(tier.up_to), pct: String(tier.pct) }));

/** What a $100 price becomes with the resellers' % on top, so the workshop keeps the same. */
const example = (pct: number) => (pct > 0 && pct < 90 ? 100 / (1 - pct / 100) : 100);

const STORE_MODES: { value: ResellerMode; label: string }[] = [
  { value: 'general', label: 'Como el general' },
  { value: 'own', label: '% propio' },
  { value: 'off', label: 'Sin revendedores' },
];

/**
 * Resellers: a % added to the final price, counted like one more commission so the profit stays the same. The general
 * setting is one % or ranges by sale price; each store follows it, has its own %, or has none (direct sales).
 */
export function ResellerSettings() {
  const { profile, channels } = useData();
  const { busy, error, setError, save } = useSave();
  const saved = cleanTiers(profile?.reseller_tiers);
  const [byPrice, setByPrice] = useState(saved.length > 0);
  const [general, setGeneral] = useState(field(profile?.reseller_pct));
  const [rows, setRows] = useState<TierRow[]>(() => rowsOf(saved.length ? saved : START_TIERS));
  const [modes, setModes] = useState<Record<string, ResellerMode>>(() => Object.fromEntries(channels.map((channel) => [channel.id, resellerMode(profile, channel)])));
  const [own, setOwn] = useState<Record<string, string>>(() => Object.fromEntries(channels.map((channel) => [channel.id, field(channel.reseller_pct)])));
  const [done, setDone] = useState(false);
  if (!profile || profile.reseller_pct === undefined) return null;

  // Ranges and the store choice need the columns of the SQL «revendedores por precio».
  const ready = profile.reseller_tiers !== undefined;
  // The ranges as typed: every row but the last has a top price; the last one is "en adelante".
  const tiers: ResellerTier[] = rows.map((row, index) => ({ up_to: index === rows.length - 1 ? null : num(row.upTo), pct: num(row.pct) }));
  const modeOf = (id: string) => modes[id] ?? 'general';

  function setRow(index: number, change: Partial<TierRow>) {
    setRows(rows.map((row, at) => (at === index ? { ...row, ...change } : row)));
  }

  function submit() {
    setDone(false);
    const values = [...(byPrice ? tiers.map((tier) => tier.pct) : [num(general)]), ...channels.filter((channel) => modeOf(channel.id) === 'own').map((channel) => num(own[channel.id] ?? ''))];
    if (values.some((pct) => !(pct >= 0 && pct < 90))) return setError('El % de revendedor va de 0 a 89.');
    if (byPrice) {
      if (!ready) return setError('Falta correr el SQL «revendedores por precio» en Supabase.');
      const tops = tiers.slice(0, -1).map((tier) => Number(tier.up_to));
      if (tops.some((top, index) => !(top > 0) || (index > 0 && top <= tops[index - 1])))
        return setError('Cada rango debe terminar en un precio mayor que el anterior.');
    }
    // One flat % for older app versions that only know "igual" or "por tienda".
    const flat = byPrice ? tiers[0].pct : num(general);
    const perStore = channels.some((channel) => modeOf(channel.id) !== 'general');
    save(
      async () => {
        const first = await supabase
          .from('profiles')
          .update({ reseller_pct: flat, reseller_by_channel: perStore, ...(ready ? { reseller_tiers: byPrice ? tiers : null } : {}) })
          .eq('id', profile!.id);
        if (first.error) return first;
        for (const channel of channels) {
          const mode = modeOf(channel.id);
          const pct = mode === 'own' ? num(own[channel.id] ?? '') : mode === 'off' ? 0 : flat;
          const result = await supabase
            .from('channels')
            .update({ reseller_pct: pct, ...(ready ? { reseller_mode: mode } : {}) })
            .eq('id', channel.id);
          if (result.error) return result;
        }
        return first;
      },
      () => setDone(true),
    );
  }

  return (
    <Card>
      <Heading>Revendedores</Heading>
      <Muted>El % que le das a tus revendedores o afiliados. Se suma al precio final como una comisión más: cuando ellos venden y se llevan su parte, tú ganas lo mismo.</Muted>
      <Chips
        label="General"
        options={[
          { value: 'same', label: 'Mismo %' },
          { value: 'price', label: 'Según el precio' },
        ]}
        value={byPrice ? 'price' : 'same'}
        onChange={(value) => setByPrice(value === 'price')}
      />
      {!byPrice ? (
        <Field
          label="% para revendedores"
          unit="%"
          numeric
          value={general}
          onChangeText={setGeneral}
          placeholder="0"
          hint={num(general) > 0 ? `Ejemplo: un precio de ${money(100)} sube a ${money(example(num(general)))}.` : '0 = sin revendedores: los precios no cambian.'}
        />
      ) : (
        <>
          <Muted>Más % en lo barato y menos en lo caro. Cada precio sugerido usa el % del rango donde cae y te deja la misma ganancia.</Muted>
          {!ready && <ErrorText>Falta correr el SQL «revendedores por precio» en Supabase para poder guardarlo.</ErrorText>}
          {rows.map((row, index) => {
            const last = index === rows.length - 1;
            const from = index === 0 ? 'Desde $0' : `Más de ${money(num(rows[index - 1].upTo))}`;
            return (
              <View key={index} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                {last ? (
                  <Muted style={{ flex: 1, paddingBottom: 14 }}>{`${from} en adelante`}</Muted>
                ) : (
                  <Field style={{ flex: 1 }} label={`${from}, hasta`} unit="$" numeric value={row.upTo} onChangeText={(text) => setRow(index, { upTo: text })} />
                )}
                <Field style={{ width: 90 }} label="Se lleva" unit="%" numeric value={row.pct} onChangeText={(text) => setRow(index, { pct: text })} />
                {rows.length > 1 && (
                  <Button
                    variant="secondary"
                    label="✕"
                    onPress={() => setRows(rows.filter((_, at) => at !== index).map((item, at, list) => (at === list.length - 1 ? { ...item, upTo: '' } : item)))}
                  />
                )}
              </View>
            );
          })}
          <Button
            variant="secondary"
            label="+ Agregar rango"
            onPress={() => {
              const tops = rows.slice(0, -1).map((row) => num(row.upTo));
              const next = (tops.length ? tops[tops.length - 1] : 0) + 500;
              setRows([...rows.slice(0, -1), { upTo: String(next), pct: rows[rows.length - 1].pct }, rows[rows.length - 1]]);
            }}
          />
          <Muted>
            {cleanTiers(tiers)
              .map((tier, index, list) => `${tierRange(list, index)}: ${tier.pct}%`)
              .join(' · ')}
          </Muted>
        </>
      )}

      <Heading>Por tienda</Heading>
      <Muted>Cada tienda usa el general, su propio %, o nada. En venta directa o donde no hay revendedores pon «Sin revendedores».</Muted>
      {channels.length ? (
        channels.map((channel) => (
          <View key={channel.id}>
            <Chips label={channel.name} options={STORE_MODES} value={modeOf(channel.id)} onChange={(mode) => setModes({ ...modes, [channel.id]: mode })} />
            {modeOf(channel.id) === 'own' && (
              <Field label={`% propio de ${channel.name}`} unit="%" numeric value={own[channel.id] ?? ''} onChangeText={(text) => setOwn({ ...own, [channel.id]: text })} placeholder="0" />
            )}
          </View>
        ))
      ) : (
        <Muted>Primero agrega tus tiendas en Canales de venta.</Muted>
      )}
      <ErrorText>{error}</ErrorText>
      <Button variant="secondary" label="Guardar revendedores" onPress={submit} loading={busy} />
      {done && <Muted>Guardado: los precios sugeridos ya lo incluyen.</Muted>}
    </Card>
  );
}
