<?php
/**
 * "I buy as a company" fields for classic and block checkout.
 * Only a malformed adoszam blocks checkout (see CompanyFieldsValidator).
 * Order data is saved with the order CRUD meta API only (HPOS safe).
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Checkout;

defined( 'ABSPATH' ) || exit;

use InvoHub\WooCommerce\Order\TaxNumber;
use InvoHub\WooCommerce\Settings;

class CompanyFields {

	/**
	 * Hooks (only when the option is on).
	 */
	public function register() {
		if ( ! Settings::sanitize_bool( Settings::get( Settings::OPT_COMPANY_FIELDS ) ) ) {
			return;
		}
		// Classic checkout.
		add_action( 'woocommerce_after_checkout_billing_form', array( $this, 'render' ) );
		add_action( 'woocommerce_after_checkout_validation', array( $this, 'validate' ), 10, 2 );
		add_action( 'woocommerce_checkout_create_order', array( $this, 'save' ), 10, 2 );
		add_action( 'wp_enqueue_scripts', array( $this, 'enqueue' ) );
		// Block checkout (server-side format validation only; no live NAV states).
		// API names checked against WooCommerce 11.3 (Blocks\Domain\Services\CheckoutFields): the
		// registration function, the woocommerce_init timing and the woocommerce_validate_additional_field action.
		add_action( 'woocommerce_init', array( $this, 'register_block_fields' ) );
		add_action( 'woocommerce_validate_additional_field', array( $this, 'validate_block_field' ), 10, 3 );
	}

	/**
	 * Classic checkout markup.
	 */
	public function render() {
		echo '<div id="invohub-company-fields" class="invohub-company-fields">';
		woocommerce_form_field(
			'invohub_is_company',
			array(
				'type'  => 'checkbox',
				'label' => __( 'I am buying as a company', 'invohub-for-woocommerce' ),
				'class' => array( 'form-row-wide' ),
			),
			''
		);
		echo '<div id="invohub-company-detail" hidden>';
		woocommerce_form_field(
			'invohub_tax_number',
			array(
				'type'        => 'text',
				'label'       => __( 'Tax number', 'invohub-for-woocommerce' ),
				'placeholder' => '12345678-1-23',
				'class'       => array( 'form-row-wide' ),
			),
			''
		);
		woocommerce_form_field(
			'invohub_company_name',
			array(
				'type'  => 'text',
				'label' => __( 'Company name', 'invohub-for-woocommerce' ),
				'class' => array( 'form-row-wide' ),
			),
			''
		);
		echo '<p id="invohub-lookup-status" class="invohub-lookup-status" role="status" aria-live="polite"></p>';
		echo '</div></div>';
	}

	/**
	 * Classic validation: block only a malformed adoszam.
	 *
	 * @param array     $data   Posted checkout data.
	 * @param \WP_Error $errors Error collector.
	 */
	public function validate( $data, $errors ) {
		$is_company = ! empty( $_POST['invohub_is_company'] ); // phpcs:ignore WordPress.Security.NonceVerification -- WooCommerce verifies the checkout nonce before this hook.
		$tax        = isset( $_POST['invohub_tax_number'] ) ? sanitize_text_field( wp_unslash( $_POST['invohub_tax_number'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification
		if ( 'invalid_tax_number' === CompanyFieldsValidator::error( $is_company, $tax ) ) {
			$errors->add( 'invohub_tax_number', __( 'The tax number is not valid. Check the digits (format 12345678-1-23).', 'invohub-for-woocommerce' ) );
		}
	}

	/**
	 * Save onto the order (CRUD meta) and mirror the company name into billing company.
	 *
	 * @param \WC_Order $order Order being created.
	 * @param array     $data  Posted checkout data.
	 */
	public function save( $order, $data ) {
		$is_company = ! empty( $_POST['invohub_is_company'] ); // phpcs:ignore WordPress.Security.NonceVerification
		if ( ! $is_company ) {
			return;
		}
		$tax  = isset( $_POST['invohub_tax_number'] ) ? sanitize_text_field( wp_unslash( $_POST['invohub_tax_number'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification
		$name = isset( $_POST['invohub_company_name'] ) ? sanitize_text_field( wp_unslash( $_POST['invohub_company_name'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification
		$order->update_meta_data( '_invohub_is_company', '1' );
		if ( TaxNumber::is_foreign( $tax ) || TaxNumber::is_eu_hu_format( $tax ) ) {
			$order->update_meta_data( '_invohub_eu_vat_number', strtoupper( preg_replace( '/\s+/', '', $tax ) ) );
		} else {
			$order->update_meta_data( '_invohub_tax_number', TaxNumber::format( $tax ) );
		}
		if ( '' !== $name ) {
			$order->set_billing_company( $name );
		}
	}

	/**
	 * Enqueue the lookup script on the checkout page only.
	 */
	public function enqueue() {
		if ( ! function_exists( 'is_checkout' ) || ! is_checkout() || is_order_received_page() ) {
			return;
		}
		wp_enqueue_script( 'invohub-wc-checkout', plugins_url( 'assets/checkout.js', INVOHUB_WC_FILE ), array(), INVOHUB_WC_VERSION, true );
		wp_localize_script(
			'invohub-wc-checkout',
			'invohubCheckout',
			array(
				'url'   => \WC_AJAX::get_endpoint( TaxLookupAjax::ACTION ),
				'nonce' => wp_create_nonce( TaxLookupAjax::ACTION ),
				'text'  => array(
					'checking'      => __( 'Checking the tax number...', 'invohub-for-woocommerce' ),
					'valid'         => __( 'Tax number found. You can edit the details.', 'invohub-for-woocommerce' ),
					'validNoDetail' => __( 'Tax number is valid. Please fill in the company details.', 'invohub-for-woocommerce' ),
					'invalid'       => __( 'The tax number is not valid. Check the digits.', 'invohub-for-woocommerce' ),
					'notFound'      => __( 'We could not find this tax number. You can still place the order.', 'invohub-for-woocommerce' ),
					'unavailable'   => __( 'The tax register is not available now. You can still place the order.', 'invohub-for-woocommerce' ),
					'euHu'          => __( 'Please enter the full tax number (12345678-1-23) so we can look the company up.', 'invohub-for-woocommerce' ),
					'foreign'       => __( 'Foreign company: please fill in the details.', 'invohub-for-woocommerce' ),
				),
			)
		);
	}

	/**
	 * Block checkout: register the additional fields.
	 */
	public function register_block_fields() {
		if ( ! function_exists( 'woocommerce_register_additional_checkout_field' ) ) {
			return;
		}
		// The function throws on a bad definition; never let that break the whole site.
		try {
			woocommerce_register_additional_checkout_field(
				array(
					'id'       => 'invohub/is-company',
					'label'    => __( 'I am buying as a company', 'invohub-for-woocommerce' ),
					'location' => 'contact',
					'type'     => 'checkbox',
				)
			);
			woocommerce_register_additional_checkout_field(
				array(
					'id'       => 'invohub/tax-number',
					'label'    => __( 'Tax number (companies)', 'invohub-for-woocommerce' ),
					'location' => 'contact',
					'type'     => 'text',
				)
			);
		} catch ( \Exception $e ) {
			return;
		}
	}

	/**
	 * Block checkout format validation on submit.
	 *
	 * @param \WP_Error $errors Collector.
	 * @param string    $field  Field id.
	 * @param mixed     $value  Value.
	 */
	public function validate_block_field( $errors, $field, $value ) {
		if ( 'invohub/tax-number' === $field && is_string( $value ) && '' !== trim( $value ) ) {
			if ( 'invalid_tax_number' === CompanyFieldsValidator::error( true, $value ) ) {
				$errors->add( 'invohub_tax_number', __( 'The tax number is not valid. Check the digits (format 12345678-1-23).', 'invohub-for-woocommerce' ) );
			}
		}
	}
}
