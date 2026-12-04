import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';

class VatRateSelectorWidget extends StatelessWidget {
  final String selectedVatRate; // '19 %', '7 %', 'none'
  final ValueChanged<String> onVatChanged;
  final double amount;
  final bool isGross;
  final bool isDe;

  const VatRateSelectorWidget({
    super.key,
    required this.selectedVatRate,
    required this.onVatChanged,
    required this.amount,
    required this.isGross,
    required this.isDe,
  });

  @override
  Widget build(BuildContext context) {
    double vatPercent = 0.0;
    if (selectedVatRate == '19 %') vatPercent = 0.19;
    if (selectedVatRate == '7 %') vatPercent = 0.07;

    double net = 0.0;
    double vatAmount = 0.0;
    double gross = 0.0;

    if (isGross) {
      gross = amount;
      net = vatPercent > 0 ? gross / (1 + vatPercent) : gross;
      vatAmount = gross - net;
    } else {
      net = amount;
      vatAmount = net * vatPercent;
      gross = net + vatAmount;
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          isDe ? 'MwSt.-Satz auf dem Beleg' : 'VAT rate on the receipt',
          style: const TextStyle(
            color: AppColors.textPrimary,
            fontSize: 13,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            for (final vat in ['19 %', '7 %', 'none'])
              Expanded(
                child: Padding(
                  padding: EdgeInsets.only(
                    right: vat != 'none' ? 8.0 : 0,
                  ),
                  child: GestureDetector(
                    onTap: () => onVatChanged(vat),
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: selectedVatRate == vat ? const Color(0xFF10B981) : AppColors.surface,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: selectedVatRate == vat ? const Color(0xFF10B981) : AppColors.border,
                          width: selectedVatRate == vat ? 1.5 : 1,
                        ),
                      ),
                      child: Text(
                        vat,
                        style: TextStyle(
                          color: selectedVatRate == vat ? Colors.white : AppColors.textPrimary,
                          fontSize: 13,
                          fontWeight: selectedVatRate == vat ? FontWeight.w800 : FontWeight.w600,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
        const SizedBox(height: 6),
        Text(
          isDe ? 'Unten auf dem Beleg abgedruckt. Im Zweifel 19 % beibehalten.' : 'Printed at the bottom of the receipt. If unsure, keep 19 %.',
          style: const TextStyle(
            color: AppColors.textSecondary,
            fontSize: 11.5,
          ),
        ),
        const SizedBox(height: 16),
        // Breakdown Card
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            children: [
              _row(isDe ? 'Netto' : 'Net', '${net.toStringAsFixed(2)} €', AppColors.textPrimary, FontWeight.w700),
              const SizedBox(height: 10),
              _row('VAT ${selectedVatRate == 'none' ? '0 %' : selectedVatRate}', '${vatAmount.toStringAsFixed(2)} €', AppColors.textSecondary, FontWeight.w600),
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 10),
                child: Divider(height: 1, color: AppColors.border),
              ),
              _row(isDe ? 'Brutto – kommt aus der Kasse' : 'Gross – comes out of the till', '${gross.toStringAsFixed(2)} €', AppColors.textPrimary, FontWeight.w900),
            ],
          ),
        ),
      ],
    );
  }

  Widget _row(String label, String value, Color color, FontWeight fw) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: TextStyle(color: color, fontSize: 13, fontWeight: fw)),
        Text(value, style: TextStyle(color: color, fontSize: 13.5, fontWeight: fw)),
      ],
    );
  }
}
