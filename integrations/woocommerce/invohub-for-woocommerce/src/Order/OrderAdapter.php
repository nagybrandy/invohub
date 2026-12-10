<?php
/**
 * WC_Order to plain array DTO. The only class that reads WC_Order for the payload.
 * HPOS safe: CRUD getters and order meta API only, never post meta.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Order;

defined( 'ABSPATH' ) || exit;

class OrderAdapter {

	/**
	 * Build the DTO PayloadBuilder expects.
	 *
	 * @param \WC_Order $order Order.
	 * @return array
	 */
	public function to_dto( \WC_Order $order ) {
		$items = array();
		foreach ( $order->get_items() as $item ) {
			$sku     = '';
			$product = is_callable( array( $item, 'get_product' ) ) ? $item->get_product() : false;
			if ( $product ) {
				$sku = (string) $product->get_sku();
			}
			$items[] = $this->item_dto( 'product', $item, $item->get_name(), $sku, (float) $item->get_quantity() );
		}
		foreach ( $order->get_items( 'shipping' ) as $item ) {
			$items[] = $this->item_dto( 'shipping', $item, $item->get_method_title(), '', 1 );
		}
		foreach ( $order->get_items( 'fee' ) as $item ) {
			$items[] = $this->item_dto( 'fee', $item, $item->get_name(), '', 1 );
		}

		$coupons = array();
		foreach ( $order->get_items( 'coupon' ) as $coupon ) {
			$coupons[] = array(
				'code'         => (string) $coupon->get_code(),
				'discount'     => (string) $coupon->get_discount(),
				'discount_tax' => (string) $coupon->get_discount_tax(),
			);
		}

		return array(
			'id'                   => $order->get_id(),
			'number'               => (string) $order->get_order_number(),
			'status'               => (string) $order->get_status(),
			'created_at'           => $this->iso( $order->get_date_created() ),
			'paid_at'              => $this->iso( $order->get_date_paid() ),
			'completed_at'         => $this->iso( $order->get_date_completed() ),
			'currency'             => (string) $order->get_currency(),
			'prices_include_tax'   => (bool) $order->get_prices_include_tax(),
			'total'                => (string) $order->get_total(),
			'total_tax'            => (string) $order->get_total_tax(),
			'customer_note'        => (string) $order->get_customer_note(),
			'billing'              => array(
				'first_name' => (string) $order->get_billing_first_name(),
				'last_name'  => (string) $order->get_billing_last_name(),
				'company'    => (string) $order->get_billing_company(),
				'email'      => (string) $order->get_billing_email(),
				'country'    => (string) $order->get_billing_country(),
				'postcode'   => (string) $order->get_billing_postcode(),
				'city'       => (string) $order->get_billing_city(),
				'address_1'  => (string) $order->get_billing_address_1(),
				'address_2'  => (string) $order->get_billing_address_2(),
			),
			'shipping'             => $order->has_shipping_address() ? array(
				'country'   => (string) $order->get_shipping_country(),
				'postcode'  => (string) $order->get_shipping_postcode(),
				'city'      => (string) $order->get_shipping_city(),
				'address_1' => (string) $order->get_shipping_address_1(),
				'address_2' => (string) $order->get_shipping_address_2(),
			) : null,
			'is_company'           => $this->truthy( $order->get_meta( '_invohub_is_company' ) ) || $this->truthy( $order->get_meta( '_wc_other/invohub/is-company' ) ),
			'tax_number'           => $this->first_meta( $order, array( '_invohub_tax_number', '_wc_other/invohub/tax-number' ) ),
			'eu_vat_number'        => (string) $order->get_meta( '_invohub_eu_vat_number' ),
			'items'                => $items,
			'coupons'              => $coupons,
			'payment_method'       => (string) $order->get_payment_method(),
			'payment_method_title' => (string) $order->get_payment_method_title(),
			'transaction_id'       => (string) $order->get_transaction_id(),
			'shop_url'             => home_url(),
		);
	}

	/**
	 * Checkbox-ish meta value.
	 *
	 * @param mixed $v Meta value.
	 * @return bool
	 */
	private function truthy( $v ) {
		return in_array( (string) $v, array( '1', 'yes', 'true' ), true );
	}

	/**
	 * First non-empty order meta of several keys (classic fields, then block checkout fields).
	 *
	 * @param \WC_Order $order Order.
	 * @param string[]  $keys  Meta keys.
	 * @return string
	 */
	private function first_meta( \WC_Order $order, array $keys ) {
		foreach ( $keys as $key ) {
			$v = (string) $order->get_meta( $key );
			if ( '' !== $v ) {
				return $v;
			}
		}
		return '';
	}

	/**
	 * One line DTO.
	 *
	 * @param string              $type     product|shipping|fee.
	 * @param \WC_Order_Item      $item     Line item.
	 * @param string              $name     Display name.
	 * @param string              $sku      SKU.
	 * @param float|int           $quantity Quantity.
	 * @return array
	 */
	private function item_dto( $type, $item, $name, $sku, $quantity ) {
		return array(
			'type'         => $type,
			'name'         => (string) $name,
			'sku'          => $sku,
			'quantity'     => $quantity,
			'total'        => (string) $item->get_total(),
			'total_tax'    => (string) $item->get_total_tax(),
			'subtotal'     => 'product' === $type ? (string) $item->get_subtotal() : (string) $item->get_total(),
			'rate_percent' => $this->rate_percent( $item ),
		);
	}

	/**
	 * The shop's configured rate for the line; null when there is none or more than one.
	 *
	 * @param \WC_Order_Item $item Line item.
	 * @return float|null
	 */
	private function rate_percent( $item ) {
		$taxes = is_callable( array( $item, 'get_taxes' ) ) ? $item->get_taxes() : array();
		$total = isset( $taxes['total'] ) && is_array( $taxes['total'] ) ? $taxes['total'] : array();
		$ids   = array_keys( array_filter( $total, 'strlen' ) );
		if ( 1 !== count( $ids ) ) {
			return null;
		}
		$percent = \WC_Tax::get_rate_percent_value( $ids[0] );
		return is_numeric( $percent ) ? (float) $percent : null;
	}

	/**
	 * UTC ISO 8601 or null.
	 *
	 * @param \WC_DateTime|null $date Date.
	 * @return string|null
	 */
	private function iso( $date ) {
		if ( ! $date ) {
			return null;
		}
		$utc = clone $date;
		$utc->setTimezone( new \DateTimeZone( 'UTC' ) );
		return $utc->format( DATE_ATOM );
	}
}
