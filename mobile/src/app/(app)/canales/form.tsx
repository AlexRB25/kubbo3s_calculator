import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Switch, Text } from 'react-native';

import { Button, confirmDelete, ErrorText, Field, Muted, Row, Screen } from '@/components/ui';
import { Colors } from '@/constants/theme';
import { field, num } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useData, useSave } from '@/store/data';

export default function ChannelFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { channels } = useData();
  const { busy, error, setError, save } = useSave();
  const channel = channels.find((item) => item.id === id);

  const [name, setName] = useState(channel?.name ?? '');
  const [commission, setCommission] = useState(field(channel?.commission_pct));
  const [tax, setTax] = useState(field(channel?.tax_pct));
  const [fixedFee, setFixedFee] = useState(field(channel?.fixed_fee));
  const [shipping, setShipping] = useState(field(channel?.shipping_cost));
  const [pays, setPays] = useState(channel?.pays_shipping !== false);
  const [discount, setDiscount] = useState(field(channel?.shipping_discount_pct));

  function submit() {
    if (!name.trim()) return setError('Ponle nombre al canal.');
    if (num(commission) < 0 || num(commission) >= 100) return setError('La comisión debe estar entre 0 y 99%.');
    if (num(tax) < 0 || num(commission) + num(tax) >= 100) return setError('Comisión más impuestos deben sumar menos de 100%.');
    if (num(discount) < 0 || num(discount) > 100) return setError('El descuento al envío va de 0 a 100%.');
    // Before the SQL of these columns runs, a channel that keeps the defaults still saves.
    const shippingMode: { pays_shipping?: boolean; shipping_discount_pct?: number } = channel?.pays_shipping !== undefined || !pays || num(discount) > 0 ? { pays_shipping: pays, shipping_discount_pct: num(discount) } : {};
    const row = {
      name: name.trim(),
      commission_pct: num(commission),
      // A list of taxes made on the web keeps its total.
      ...(channel?.taxes?.length ? {} : { tax_pct: num(tax) }),
      fixed_fee: num(fixedFee),
      shipping_cost: num(shipping),
      ...shippingMode,
      ...(channel ? {} : { sort: channels.length + 1 }),
    };
    save(() => (channel ? supabase.from('channels').update(row).eq('id', channel.id) : supabase.from('channels').insert(row)));
  }

  return (
    <Screen>
      <Field label="Nombre" value={name} onChangeText={setName} placeholder="Mercado Libre" maxLength={40} />
      <Field
        label="Comisión"
        unit="%"
        numeric
        value={commission}
        onChangeText={setCommission}
        placeholder="0"
        hint="Porcentaje del precio que se queda la plataforma."
      />
      {channel?.taxes?.length ? (
        <Muted>
          {`Impuestos: ${channel.taxes.map((tax) => `${tax.name} ${tax.pct}%${tax.net ? ' (sin IVA)' : ''}`).join(' + ')} = ${Number(channel.tax_pct).toFixed(2)}% del precio. Se editan desde la web.`}
        </Muted>
      ) : (
      <Field
        label="Impuestos"
        unit="%"
        numeric
        value={tax}
        onChangeText={setTax}
        placeholder="0"
        hint="Retenciones de IVA e ISR de la plataforma o los que pagas tú. Se descuentan como la comisión."
      />
      )}
      <Field
        label="Cargo fijo por pieza"
        unit="$"
        numeric
        value={fixedFee}
        onChangeText={setFixedFee}
        placeholder="0"
        hint="Por ejemplo, el costo fijo por unidad en publicaciones de precio bajo."
      />
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ color: Colors.text, flex: 1 }}>Yo pago el envío (envío gratis)</Text>
        <Switch value={pays} onValueChange={setPays} trackColor={{ true: Colors.accent }} />
      </Row>
      <Muted>
        {pays
          ? 'Los precios sugeridos de este canal ya traen el envío y lo que el canal cobra sobre él.'
          : 'El comprador paga el envío: los precios no lo incluyen, solo el embalaje.'}
      </Muted>
      {pays && (
        <>
          <Field
            label="Envío que pagas por venta"
            unit="$"
            numeric
            value={shipping}
            onChangeText={setShipping}
            placeholder="0"
            hint="Si el canal tiene paqueterías (se eligen en la web), solo se usa cuando ninguna cotiza."
          />
          <Field
            label="Descuento al envío"
            unit="%"
            numeric
            value={discount}
            onChangeText={setDiscount}
            placeholder="0"
            hint="Si el canal te rebaja el envío, como el «50% OFF» de Mercado Libre."
          />
        </>
      )}

      <ErrorText>{error}</ErrorText>
      <Button label="Guardar" onPress={submit} loading={busy} />
      {channel && (
        <Button
          variant="danger"
          icon="trash"
          label="Eliminar canal"
          disabled={busy}
          onPress={() =>
            confirmDelete(`Se eliminará "${channel.name}". Las ventas ya registradas conservan su nombre.`, () =>
              save(() => supabase.from('channels').delete().eq('id', channel.id)),
            )
          }
        />
      )}
    </Screen>
  );
}
