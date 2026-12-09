<?php
/**
 * Company fields: classic checkout (validation, saved meta) and block checkout
 * (additional checkout fields API, verified against the installed WooCommerce).
 *
 * @package InvoHub_For_WooCommerce
 */

use Automattic\WooCommerce\Blocks\Domain\Services\CheckoutFields;
use Automattic\WooCommerce\Blocks\Package;
use InvoHub\WooCommerce\Checkout\CompanyFields;
use InvoHub\WooCommerce\Order\OrderAdapter;

class CompanyFieldsTest extends IntegrationTestCase {

	const VALID   = '12345676-2-41';
	const INVALID = '12345678-2-41';

	/** @var CompanyFields */
	private $fields;

	public function set_up() {
		parent::set_up();
		$this->fields = new CompanyFields();
	}

	private function errors_for( $is_company, $tax ) {
		$_POST['invohub_is_company'] = $is_company ? '1' : '';
		$_POST['invohub_tax_number'] = $tax;
		$errors                      = new WP_Error();
		$this->fields->validate( array(), $errors );
		return $errors;
	}

	// ---- Classic checkout -------------------------------------------------

	public function test_classic_markup_has_the_three_fields_and_the_status_line() {
		ob_start();
		$this->fields->render();
		$html = ob_get_clean();
		foreach ( array( 'invohub_is_company', 'invohub_tax_number', 'invohub_company_name', 'invohub-lookup-status' ) as $needle ) {
			$this->assertStringContainsString( $needle, $html );
		}
	}

	public function test_classic_hooks_are_wired() {
		$this->assertNotFalse( has_action( 'woocommerce_after_checkout_billing_form' ) );
		$this->assertNotFalse( has_action( 'woocommerce_after_checkout_validation' ) );
		$this->assertNotFalse( has_action( 'woocommerce_checkout_create_order' ) );
	}

	public function test_a_malformed_tax_number_blocks_checkout() {
		$errors = $this->errors_for( true, self::INVALID );
		$this->assertContains( 'invohub_tax_number', $errors->get_error_codes() );
	}

	public function test_valid_empty_or_non_company_input_does_not_block() {
		$this->assertSame( array(), $this->errors_for( true, self::VALID )->get_error_codes() );
		$this->assertSame( array(), $this->errors_for( true, '' )->get_error_codes(), 'empty never blocks' );
		$this->assertSame( array(), $this->errors_for( false, self::INVALID )->get_error_codes(), 'unchecked never blocks' );
		$this->assertSame( array(), $this->errors_for( true, 'ATU12345678' )->get_error_codes(), 'foreign company never blocks' );
	}

	public function test_company_data_is_saved_as_order_meta_and_billing_company() {
		$_POST['invohub_is_company']   = '1';
		$_POST['invohub_tax_number']   = '12345676241';
		$_POST['invohub_company_name'] = 'Teszt Kft.';
		$order                         = $this->make_order();
		do_action( 'woocommerce_checkout_create_order', $order, array() );
		$order->save();

		$fresh = $this->reload( $order->get_id() );
		$this->assertSame( '1', $fresh->get_meta( '_invohub_is_company' ) );
		$this->assertSame( self::VALID, $fresh->get_meta( '_invohub_tax_number' ) );
		$this->assertSame( 'Teszt Kft.', $fresh->get_billing_company() );

		$dto = ( new OrderAdapter() )->to_dto( $fresh );
		$this->assertTrue( $dto['is_company'] );
		$this->assertSame( self::VALID, $dto['tax_number'] );
	}

	public function test_nothing_is_saved_when_the_checkbox_is_off() {
		$_POST['invohub_tax_number'] = self::VALID;
		$order                       = $this->make_order();
		$this->fields->save( $order, array() );
		$order->save();
		$this->assertSame( '', (string) $this->reload( $order->get_id() )->get_meta( '_invohub_is_company' ) );
	}

	public function test_eu_vat_number_goes_to_its_own_meta() {
		$_POST['invohub_is_company'] = '1';
		$_POST['invohub_tax_number'] = 'ATU12345678';
		$order                       = $this->make_order();
		$this->fields->save( $order, array() );
		$order->save();
		$fresh = $this->reload( $order->get_id() );
		$this->assertSame( 'ATU12345678', $fresh->get_meta( '_invohub_eu_vat_number' ) );
		$this->assertSame( '', (string) $fresh->get_meta( '_invohub_tax_number' ) );
	}

	// ---- Block checkout (WooCommerce additional checkout fields API) -------

	private function checkout_fields() {
		return Package::container()->get( CheckoutFields::class );
	}

	public function test_block_api_names_exist_in_this_woocommerce() {
		$this->assertTrue( function_exists( 'woocommerce_register_additional_checkout_field' ) );
		$this->assertTrue( class_exists( CheckoutFields::class ) );
		$this->assertGreaterThan( 0, did_action( 'woocommerce_init' ) );
		$this->assertTrue( method_exists( $this->checkout_fields(), 'validate_field' ) );
		$this->assertTrue( method_exists( $this->checkout_fields(), 'get_additional_fields' ) );
	}

	public function test_block_fields_are_registered_with_the_expected_ids_location_and_type() {
		$registered = $this->checkout_fields()->get_additional_fields();
		$this->assertArrayHasKey( 'invohub/is-company', $registered );
		$this->assertArrayHasKey( 'invohub/tax-number', $registered );
		$this->assertSame( 'contact', $registered['invohub/is-company']['location'] );
		$this->assertSame( 'checkbox', $registered['invohub/is-company']['type'] );
		$this->assertSame( 'contact', $registered['invohub/tax-number']['location'] );
		$this->assertSame( 'text', $registered['invohub/tax-number']['type'] );
		$this->assertContains( 'invohub/tax-number', $this->checkout_fields()->get_contact_fields_keys() );
		$this->assertFalse( $registered['invohub/tax-number']['required'], 'never required: only a malformed number blocks' );
	}

	public function test_block_validation_rejects_a_malformed_tax_number_only() {
		$registered = $this->checkout_fields()->get_additional_fields();
		$field      = $registered['invohub/tax-number'];

		$bad = $this->checkout_fields()->validate_field( $field, self::INVALID );
		$this->assertContains( 'invohub_tax_number', $bad->get_error_codes() );

		$this->assertSame( array(), $this->checkout_fields()->validate_field( $field, self::VALID )->get_error_codes() );
		$this->assertSame( array(), $this->checkout_fields()->validate_field( $field, '' )->get_error_codes() );
		$this->assertSame( array(), $this->checkout_fields()->validate_field( $field, 'ATU12345678' )->get_error_codes() );
	}

	public function test_block_values_are_stored_under_the_keys_the_adapter_reads() {
		$order = $this->make_order();
		$this->checkout_fields()->persist_field_for_order( 'invohub/is-company', true, $order, 'other', false );
		$this->checkout_fields()->persist_field_for_order( 'invohub/tax-number', self::VALID, $order, 'other', false );
		$order->save();

		$fresh = $this->reload( $order->get_id() );
		$this->assertSame( '1', $fresh->get_meta( '_wc_other/invohub/is-company' ) );
		$this->assertSame( self::VALID, $fresh->get_meta( '_wc_other/invohub/tax-number' ) );

		$dto = ( new OrderAdapter() )->to_dto( $fresh );
		$this->assertTrue( $dto['is_company'] );
		$this->assertSame( self::VALID, $dto['tax_number'] );
	}

	public function test_registering_twice_does_not_break_the_site() {
		// WooCommerce throws or warns on a duplicate id; the plugin must swallow it.
		$this->setExpectedIncorrectUsage( 'woocommerce_register_additional_checkout_field' );
		$this->fields->register_block_fields();
		$this->assertTrue( true );
	}
}
