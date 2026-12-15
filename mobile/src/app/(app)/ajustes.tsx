import { useState } from 'react';
import { Alert, View } from 'react-native';

import { ResellerSettings } from '@/components/reseller-settings';
import { Button, Chips, ErrorText, Field, Muted, Screen } from '@/components/ui';
import { CURRENCIES, loadRates, type Currency } from '@/lib/currency';
import { levelPrices, priceLevels, profitAt, profitTiers, tierRange } from '@/lib/costs';
import { field, money, moneyIn, num } from '@/lib/format';
import { draftOf, marginOnPrice, readLevels } from '@/lib/levels';
import type { Channel, ProfitTier } from '@/lib/types';
import { supabase } from '@/lib/supabase';
import { useData, useSave } from '@/store/data';

type TierRow = { upTo: string; pct: string };
/** Example ranges by production cost, to start from when there are none saved. */
const START_TIERS: ProfitTier[] = [
  { up_to: 25, pct: 200 },
  { up_to: 50, pct: 150 },
  { up_to: 100, pct: 100 },
  { up_to: null, pct: 80 },
];
const rowsOf = (tiers: ProfitTier[]): TierRow[] => tiers.map((tier) => ({ upTo: tier.up_to == null ? '' : String(tier.up_to), pct: String(tier.pct) }));

export default function SettingsScreen() {
  const { profile, channels } = useData();
  const { busy, error, setError, save } = useSave();

  const [name, setName] = useState(profile?.name ?? '');
  const [businessName, setBusinessName] = useState(profile?.business_name ?? '');
  const [kwhPrice, setKwhPrice] = useState(field(profile?.kwh_price));
  const [levels, setLevels] = useState(() => draftOf(priceLevels(profile)));
  // The usual profit: one % for everything, or ranges by what the piece costs to make.
  const savedTiers = profitTiers(profile);
  const [byCost, setByCost] = useState(savedTiers.length > 0);
  const [rows, setRows] = useState<TierRow[]>(() => rowsOf(savedTiers.length ? savedTiers : START_TIERS));
  // The ranges as typed: every row but the last has a top cost; the last one is "en adelante".
  const tiers: ProfitTier[] = rows.map((row, index) => ({ up_to: index === rows.length - 1 ? null : num(row.upTo), pct: num(row.pct) }));
  const setRow = (index: number, change: Partial<TierRow>) => setRows(rows.map((row, at) => (at === index ? { ...row, ...change } : row)));
  // With ranges, the flat "normal" kept for older app versions is the highest one.
  const typed = readLevels(byCost ? { ...levels, normal: String(Math.max(...tiers.map((tier) => tier.pct))) } : levels);
  // A piece that costs 100 in a channel without commission: what each level charges.
  const exampleLevels = 'levels' in typed ? (byCost ? priceLevels({ price_levels: { ...typed.levels, normal_tiers: tiers } }, null, 100) : typed.levels) : null;
  const example = exampleLevels ? levelPrices(100, { commission_pct: 0, tax_pct: 0, fixed_fee: 0 } as Channel, exampleLevels) : null;

  function submit() {
    if ('error' in typed) return setError(typed.error);
    if (byCost) {
      if (tiers.some((tier) => !(tier.pct >= 0 && tier.pct <= 1000))) return setError('Cada ganancia va de 0% a 1000% del costo.');
      const tops = tiers.slice(0, -1).map((tier) => Number(tier.up_to));
      if (tops.some((top, index) => !(top > 0) || (index > 0 && top <= tops[index - 1]))) return setError('Cada rango debe terminar en un costo mayor que el anterior.');
    }
    save(() =>
      supabase
        .from('profiles')
        .update({
          name: name.trim(),
          business_name: businessName.trim(),
          kwh_price: num(kwhPrice),
          price_levels: { ...typed.levels, normal_tiers: byCost ? tiers : null },
          margin_pct: marginOnPrice(typed.levels.normal),
        })
        .eq('id', profile!.id),
    );
  }

  const currency = profile?.currency ?? 'MXN';

  // Changing the currency asks whether to convert every amount already written at today's rate.
  async function chooseCurrency(next: Currency) {
    if (next === currency) return;
    const rates = await loadRates();
    const factor = rates[next] / rates[currency];
    const change = (convert: boolean) =>
      save(
        () => supabase.rpc('change_currency', { p_from: currency, p_to: next, p_factor: convert ? factor : null }),
        // The amounts on this screen were converted too.
        () => setKwhPrice(field(convert ? Math.round(num(kwhPrice) * factor * 10000) / 10000 : num(kwhPrice))),
      );
    Alert.alert(
      `Cambiar a ${next}`,
      `Tipo de cambio de hoy: 1 ${currency} = ${moneyIn(factor, next, 4)} ${next} (${moneyIn(250, currency)} → ${moneyIn(250 * factor, next)}).

¿Convertimos lo que ya escribiste? Precios, costos, compras, gastos, luz, impresoras, embalaje, paqueterías y ventas.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Solo cambiar la moneda', onPress: () => change(false) },
        { text: 'Convertir todo', onPress: () => change(true) },
      ],
    );
  }

  return (
    <Screen>
      <Field label="Tu nombre" value={name} onChangeText={setName} maxLength={40} />
      <Field label="Nombre del negocio" value={businessName} onChangeText={setBusinessName} maxLength={60} />
      <Chips label="Moneda" options={CURRENCIES.map((item) => ({ value: item.code, label: item.code }))} value={currency} onChange={chooseCurrency} />
      <Muted>Tus costos y precios se escriben y se muestran en ella. Al cambiarla te preguntamos si convertimos lo que ya escribiste.</Muted>
      {profile && profile.number_format !== undefined && (
        <>
          <Chips
            label="Miles y decimales"
            options={[
              { value: 'auto', label: 'Según mi moneda' },
              { value: 'dot', label: '1,234.56' },
              { value: 'comma', label: '1.234,56' },
            ]}
            value={profile.number_format?.decimals ?? 'auto'}
            onChange={(decimals) =>
              save(() => supabase.from('profiles').update({ number_format: { ...profile.number_format, decimals } }).eq('id', profile.id), () => {})
            }
          />
          <Chips
            label="Mostrar la moneda como"
            options={[
              { value: 'symbol', label: 'Símbolo ($15.00)' },
              { value: 'code', label: `Con código ($15.00 ${currency})` },
            ]}
            value={profile.number_format?.code ? 'code' : 'symbol'}
            onChange={(choice) =>
              save(() => supabase.from('profiles').update({ number_format: { ...profile.number_format, code: choice === 'code' } }).eq('id', profile.id), () => {})
            }
          />
        </>
      )}
      <Field
        label="Precio de la luz por kWh"
        unit="$"
        numeric
        value={kwhPrice}
        onChangeText={setKwhPrice}
        placeholder="0"
        hint="Viene en tu recibo. Con el consumo de cada impresora suma la electricidad al costo de las piezas."
      />
      <Muted>
        Ganancia sobre lo que te cuesta hacer la pieza: 100% = ganas lo mismo que te cuesta. Descuento y mayoreo son tu límite para bajar. Valen para todos los productos;
        uno puede tener los suyos al editarlo.
      </Muted>
      <Chips
        label="Ganancia normal"
        options={[
          { value: 'same', label: 'Mismo %' },
          { value: 'cost', label: 'Según el costo' },
        ]}
        value={byCost ? 'cost' : 'same'}
        onChange={(choice) => setByCost(choice === 'cost')}
      />
      {byCost ? (
        <>
          <Muted>
            Más % en lo barato de hacer y menos en lo caro. Cada producto usa el % del rango donde cae su costo; una pieza que cuesta un poco más nunca te deja menos pesos
            que el tope del rango anterior.
          </Muted>
          {rows.map((row, index) => {
            const last = index === rows.length - 1;
            const from = index === 0 ? 'Cuesta desde $0' : `Cuesta más de ${money(num(rows[index - 1].upTo))}`;
            return (
              <View key={index} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                {last ? (
                  <Muted style={{ flex: 1, paddingBottom: 14 }}>{`${from} en adelante`}</Muted>
                ) : (
                  <Field style={{ flex: 1 }} label={`${from}, hasta`} unit="$" numeric value={row.upTo} onChangeText={(text) => setRow(index, { upTo: text })} />
                )}
                <Field style={{ width: 96 }} label="Ganas" unit="%" numeric value={row.pct} onChangeText={(text) => setRow(index, { pct: text })} />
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
              const next = (tops.length ? tops[tops.length - 1] : 0) + 100;
              setRows([...rows.slice(0, -1), { upTo: String(next), pct: rows[rows.length - 1].pct }, rows[rows.length - 1]]);
            }}
          />
          <Muted>
            {tiers
              .map((tier, index) => {
                const bottom = index > 0 ? Number(tiers[index - 1].up_to) : 0;
                const cost = tier.up_to == null ? Math.max(bottom * 1.5, bottom + 50) : (bottom + Number(tier.up_to)) / 2;
                const pct = profitAt(tiers, cost);
                return `${tierRange(tiers, index)}: si cuesta ${money(cost)} ganas ${pct}% (${money((cost * pct) / 100)}), precio ${money(cost * (1 + pct / 100))}`;
              })
              .join('\n')}
          </Muted>
          <Muted>Descuento y mayoreo nunca pasan de la ganancia normal del rango.</Muted>
        </>
      ) : (
        <Field label="Ganancia normal" unit="%" numeric value={levels.normal} onChangeText={(text) => setLevels({ ...levels, normal: text })} hint="Tu precio de siempre." />
      )}
      <Field label="Con descuento" unit="%" numeric value={levels.discount} onChangeText={(text) => setLevels({ ...levels, discount: text })} hint="Lo más que bajas en una oferta." />
      <Field label="Mayoreo" unit="%" numeric value={levels.wholesale} onChangeText={(text) => setLevels({ ...levels, wholesale: text })} hint="Lo más que bajas por volumen." />
      <Field label="Mayoreo desde" unit="pzs" numeric value={levels.wholesale_min} onChangeText={(text) => setLevels({ ...levels, wholesale_min: text })} />
      <Field
        label="Margen extra para descontar"
        unit="%"
        numeric
        value={levels.list_extra}
        onChangeText={(text) => setLevels({ ...levels, list_extra: text })}
        hint="Se suma al precio normal para publicar; así al descontar sigues ganando lo normal. 0 = sin extra."
      />
      {example && exampleLevels && (
        <Muted>
          {`Pieza que cuesta ${money(100)}, sin comisión:${exampleLevels.list_extra > 0 ? ` lista ${money(example.list)},` : ''} normal ${money(example.normal)} (ganas ${money(example.normal - 100)}, ${example.normal > 0 ? Math.round(((example.normal - 100) / example.normal) * 100) : 0}% de la venta), descuento ${money(example.discount)}, mayoreo ${money(example.wholesale)}. En cada producto ves estos precios ya con comisión y envío.`}
        </Muted>
      )}

      <ErrorText>{error}</ErrorText>
      <Button label="Guardar" onPress={submit} loading={busy} />

      <ResellerSettings key={`${profile?.reseller_pct}-${profile?.reseller_by_channel}-${JSON.stringify(profile?.reseller_tiers ?? null)}-${channels.map((channel) => `${channel.reseller_mode}${channel.reseller_pct}`).join()}`} />
    </Screen>
  );
}
