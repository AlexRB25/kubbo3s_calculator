import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Button, Card, ErrorText, Field, Line, Muted, Row, Screen, Select } from '@/components/ui';
import { filamentName } from '@/lib/costs';
import { isIsoDay, isoDay, money, num, weight } from '@/lib/format';
import { Colors } from '@/constants/theme';
import { supabase } from '@/lib/supabase';
import { useData, useSave } from '@/store/data';

export default function FilamentPurchaseScreen() {
  const { id: idParam, kind, expense: expenseId } = useLocalSearchParams<{ id?: string; kind?: string; expense?: string }>();
  const { filaments: all, suppliers, expenses: allExpenses } = useData();
  // From Gastos: this purchase is corrected instead of adding a new one.
  const editing = expenseId ? allExpenses.find((item) => item.id === expenseId) : undefined;
  const id = editing?.filament_id ?? idParam;
  // The averages and the stock, as if the purchase being edited were not there yet.
  const expenses = editing ? allExpenses.filter((item) => item.id !== editing.id) : allExpenses;
  const oldGrams = Number(editing?.grams ?? 0);
  const resinScreen = all.find((item) => item.id === id)?.kind === 'resin' || kind === 'resin';
  const filaments = all.filter((item) => (item.kind === 'resin') === resinScreen);
  const { busy, error, setError, save } = useSave();

  const [filamentId, setFilamentId] = useState<string | null>(id ?? null);
  const filament = filaments.find((item) => item.id === filamentId);
  const resin = resinScreen;
  const [grams, setGrams] = useState(editing ? String(oldGrams) : '1000');
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '');
  // Undefined until the user picks one: by default the purchase goes to the filament's usual supplier.
  const [pickedSupplier, setPickedSupplier] = useState<string | null | undefined>(editing ? (editing.supplier_id ?? null) : undefined);
  const supplierId = pickedSupplier === undefined ? (filament?.supplier_id ?? null) : pickedSupplier;
  const [date, setDate] = useState(editing?.spent_at?.slice(0, 10) ?? isoDay());

  // Same rule as the database (expense_moves_filament): everything paid ÷ every gram bought.
  const before = expenses.reduce(
    (sum, expense) => (expense.filament_id === filamentId && expense.grams ? { paid: sum.paid + Number(expense.amount), grams: sum.grams + Number(expense.grams) } : sum),
    { paid: 0, grams: 0 },
  );
  const thisCost = num(grams) > 0 ? (num(amount) / num(grams)) * 1000 : 0;
  const newCost = before.grams + num(grams) > 0 ? ((before.paid + num(amount)) / (before.grams + num(grams))) * 1000 : 0;
  // A typo (grams as kilos, a missing zero) shows up as a price no spool has.
  const [low, high] = resin ? [100, 5000] : [50, 2000];
  const odd =
    num(grams) > 0 && num(amount) > 0 && (thisCost < low || thisCost > high)
      ? `Sale a ${money(thisCost)} por ${resin ? 'litro' : 'kg'}, fuera de lo normal (${money(low)} a ${money(high)}). Revisa la cantidad (va en ${resin ? 'ml' : 'gramos'}: 1 ${resin ? 'L' : 'kg'} = 1000) y el total pagado.`
      : '';

  function submit() {
    if (!filament) return setError(resin ? 'Elige la resina que compraste.' : 'Elige el filamento que compraste.');
    if (num(grams) <= 0) return setError(resin ? 'Indica cuántos ml compraste.' : 'Indica cuántos gramos compraste.');
    if (!isIsoDay(date)) return setError('Escribe la fecha como AAAA-MM-DD.');
    const row = {
      category: 'filament' as const,
      amount: num(amount),
      note: editing?.note || `Compra de ${filamentName(filament)}`,
      spent_at: date,
      supplier_id: supplierId,
      filament_id: filament.id,
      grams: num(grams),
    };
    const store = () => save(() => (editing ? supabase.from('expenses').update(row).eq('id', editing.id) : supabase.from('expenses').insert(row)));
    if (!odd) return store();
    Alert.alert('¿Seguro?', odd, [
      { text: 'Corregir', style: 'cancel' },
      { text: editing ? 'Guardar así' : 'Registrar así', onPress: store },
    ]);
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: editing ? 'Editar compra' : resin ? 'Comprar resina' : 'Comprar filamento' }} />
      <Select
        label={resin ? 'Resina' : 'Filamento'}
        value={filamentId}
        onChange={(value) => !editing && setFilamentId(value)}
        options={filaments.map((item) => ({ value: item.id, label: filamentName(item), hint: `Quedan ${weight(item.stock_g, item.kind === 'resin')}` }))}
      />
      <Row>
        <Field style={{ flex: 1 }} label="Cantidad" unit={resin ? 'ml' : 'g'} numeric value={grams} onChangeText={setGrams} />
        <Field style={{ flex: 1 }} label="Total pagado" unit="$" numeric value={amount} onChangeText={setAmount} placeholder="0" />
      </Row>
      <Select
        label="Proveedor"
        value={supplierId}
        onChange={setPickedSupplier}
        none="Sin proveedor"
        options={suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name }))}
      />
      <Field label="Fecha" value={date} onChangeText={setDate} placeholder="AAAA-MM-DD" keyboardType="numbers-and-punctuation" />

      {filament && (
        <Card>
          <Line label="Existencia después de la compra" value={weight(filament.stock_g - oldGrams + num(grams), resin)} />
          <Line label="Esta compra" value={`${money(thisCost)} por ${resin ? 'litro' : 'kg'}`} />
          <Line
            label={`Costo real por ${resin ? 'litro' : 'kg'} (tus compras)`}
            value={`${before.grams > 0 ? money((before.paid / before.grams) * 1000) : 'sin compras'} → ${money(newCost)}`}
          />
        </Card>
      )}

      {odd ? <Muted style={{ color: Colors.gold }}>⚠ {odd}</Muted> : null}
      <ErrorText>{error}</ErrorText>
      <Button label={editing ? 'Guardar cambios' : 'Registrar compra'} onPress={submit} loading={busy} />
    </Screen>
  );
}
