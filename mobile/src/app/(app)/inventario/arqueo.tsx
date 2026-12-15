import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { SpoolWeight } from '@/components/spool-weight';
import { Button, Card, Chips, ErrorText, Field, Line, Muted, Screen } from '@/components/ui';
import { costPerGram, filamentName } from '@/lib/costs';
import { isIsoDay, isoDay, money, num, weight } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useData, useSave } from '@/store/data';

const REASONS = ['Merma', 'Impresión fallida', 'Conteo físico', 'Muestra o regalo', 'Se dañó'];
/** Why something comes in without being bought. */
const ADD_REASONS = ['Regalo', 'Ya lo tenía', 'Muestra', 'Me lo prestaron'];

/**
 * Arqueo: the user types what there physically is and the difference goes in or out, with its
 * reason, as a movement of the history. It is not a purchase nor an expense.
 */
export default function CountScreen() {
  const { type, id, mode } = useLocalSearchParams<{ type: 'filament' | 'product'; id: string; mode?: 'add' | 'count' }>();
  // Agregar (gift, what was already there): an amount that is added; Arquear: what there is in total.
  const adding = mode === 'add';
  const { filaments, products } = useData();
  const { busy, error, setError, save } = useSave();
  const filament = type === 'filament' ? filaments.find((item) => item.id === id) : undefined;
  const product = type === 'product' ? products.find((item) => item.id === id) : undefined;
  const stock = filament?.stock_g ?? product?.stock ?? 0;
  const show = (value: number) => (filament ? weight(value, filament.kind === 'resin') : `${value} pzas`);

  const [typed, setTyped] = useState(adding ? '' : String(Math.max(0, Math.round(stock * 1000) / 1000)));
  const [reason, setReason] = useState(adding ? 'Regalo' : '');
  const [date, setDate] = useState(isoDay());
  // Filament weighed on its spool: the empty spool comes off.
  const [tare, setTare] = useState(0);
  const weighed = Boolean(filament) && filament?.kind !== 'resin';
  const net = Math.max(num(typed) - tare, 0);
  const counted = adding ? stock + net : net;
  const delta = counted - stock;

  if (!filament && !product) return <Screen><Muted>No se encontró lo que quieres arquear.</Muted></Screen>;

  function submit() {
    if (adding && !(net > 0)) return setError(tare > 0 ? 'Lo que pesaste no pasa del peso del carrete.' : 'Escribe cuánto vas a agregar.');
    if (num(typed) < 0) return setError('Lo que hay físicamente no puede ser negativo.');
    if (product && !Number.isInteger(counted)) return setError('Los productos se cuentan en piezas enteras.');
    if (Math.abs(delta) < 1e-6) return setError('Lo que hay es igual a lo registrado: no hay nada que arquear.');
    if (!reason.trim()) return setError('Indica el motivo para que quede en el historial.');
    if (!isIsoDay(date)) return setError('Escribe la fecha como AAAA-MM-DD.');
    save(() => supabase.from('inventory_adjustments').insert({ item_type: type, item_id: id, delta, note: reason.trim(), moved_at: date }));
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: adding ? 'Agregar' : 'Arquear' }} />
      <Card>
        <Line label={filament ? filamentName(filament) : product!.name} value={`Registrado: ${show(stock)}`} strong />
      </Card>
      {adding && <Muted>Lo que agregues se suma sin ser compra: no cambia tu costo por gramo.</Muted>}
      <Field
        label={adding ? (filament ? 'Cuánto agregas (g)' : 'Piezas que agregas') : filament ? 'Lo que tienes físicamente (g)' : 'Piezas que tienes físicamente'}
        numeric
        value={typed}
        onChangeText={setTyped}
      />
      {weighed && <SpoolWeight brand={filament?.brand ?? ''} onTare={setTare} />}
      {tare > 0 && num(typed) > 0 && <Muted>{`${show(num(typed))} con carrete − ${show(tare)} del carrete = ${show(net)} de filamento.`}</Muted>}
      {Math.abs(delta) > 1e-6 && (
        <Card>
          <Line label={delta < 0 ? 'Se restan' : 'Se suman'} value={show(Math.abs(delta))} />
          {filament && <Line label="A costo" value={money(Math.abs(delta) * costPerGram(filament))} />}
          <Line label="Quedan" value={show(counted)} strong />
        </Card>
      )}
      <Chips label="Motivo" options={(adding ? ADD_REASONS : REASONS).map((value) => ({ value, label: value }))} value={reason} onChange={setReason} />
      <Field label="Otro motivo" value={reason} onChangeText={setReason} placeholder="Escribe el motivo" />
      <Field label="Fecha" value={date} onChangeText={setDate} placeholder="AAAA-MM-DD" keyboardType="numbers-and-punctuation" />
      <Muted>No es una compra ni un gasto: queda en el historial de movimientos.</Muted>
      <ErrorText>{error}</ErrorText>
      <Button label={adding ? 'Agregar' : 'Guardar arqueo'} onPress={submit} loading={busy} />
    </Screen>
  );
}
