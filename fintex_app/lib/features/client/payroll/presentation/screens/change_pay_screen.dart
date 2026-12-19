import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../models/todo_task.dart';
import '../../../../../services/api_service.dart';

/// "Change pay or hours" for one employee. Sent to FinTax as a PAY_CHANGE item;
/// the employee's data is updated at the same time.
class ChangePayScreen extends StatefulWidget {
  final PayrollEmployee employee;
  const ChangePayScreen({super.key, required this.employee});

  @override
  State<ChangePayScreen> createState() => _ChangePayScreenState();
}

class _ChangePayScreenState extends State<ChangePayScreen> {
  /// Mini-job limit per month (Geringfügigkeitsgrenze) and upper end of the transition range (Midijob).
  static const double miniJobLimit = 603.0;
  static const double transitionLimit = 2000.0;
  static const double weeksPerMonth = 4.33;

  /// Stored values (same keys as the new-employee form) → labels.
  static const List<(String, String, String)> _employmentTypes = [
    ('Vollzeit', 'Full-time', 'Vollzeit'),
    ('Teilzeit', 'Part-time', 'Teilzeit'),
    ('Minijob bis 603 €', 'Mini-job up to €603', 'Minijob bis 603 €'),
    ('Aushilfe kurz', 'Short-term job', 'Kurzfristige Aushilfe'),
    ('Azubi', 'Apprentice', 'Azubi'),
    ('Werkstudent', 'Working student', 'Werkstudent'),
  ];
  static const String payHourly = 'Hourly wage';
  static const String payMonthly = 'Monthly salary';

  DateTime? _validFrom;
  String? _employmentType;
  String _payType = payHourly;
  late final TextEditingController _hoursCtrl;
  late final TextEditingController _payCtrl;
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    final e = widget.employee;
    _hoursCtrl = TextEditingController(text: (e.hoursPerWeek ?? '').trim());
    _payCtrl = TextEditingController(text: (e.wageAmount ?? '').trim());
    _payType = (e.payType ?? '').toLowerCase().contains('month') ? payMonthly : payHourly;
    _employmentType = _matchEmploymentType(e.employmentType);
    _hoursCtrl.addListener(() => setState(() {}));
    _payCtrl.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _hoursCtrl.dispose();
    _payCtrl.dispose();
    super.dispose();
  }

  String? _matchEmploymentType(String? raw) {
    final v = (raw ?? '').trim().toLowerCase();
    if (v.isEmpty) return null;
    for (final t in _employmentTypes) {
      if (t.$1.toLowerCase() == v || t.$2.toLowerCase() == v || t.$3.toLowerCase() == v) return t.$1;
    }
    if (v.contains('mini')) return 'Minijob bis 603 €';
    if (v.contains('voll') || v.contains('full')) return 'Vollzeit';
    if (v.contains('teil') || v.contains('part')) return 'Teilzeit';
    if (v.contains('kurz') || v.contains('short')) return 'Aushilfe kurz';
    if (v.contains('azubi') || v.contains('appren')) return 'Azubi';
    if (v.contains('werk') || v.contains('student')) return 'Werkstudent';
    return null;
  }

  double? _num(String s) => double.tryParse(s.trim().replaceAll(' ', '').replaceAll(',', '.'));

  double? get _monthly {
    final pay = _num(_payCtrl.text);
    if (pay == null) return null;
    if (_payType == payMonthly) return pay;
    final hours = _num(_hoursCtrl.text);
    if (hours == null) return null;
    return pay * hours * weeksPerMonth;
  }

  String _money(double v, bool isDe) {
    final parts = v.toStringAsFixed(2).split('.');
    final intPart = parts[0].replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => isDe ? '.' : ',');
    return isDe ? '$intPart,${parts[1]} €' : '$intPart.${parts[1]} €';
  }

  String _dateLabel(DateTime d) =>
      '${d.day.toString().padLeft(2, '0')}.${d.month.toString().padLeft(2, '0')}.${d.year}';

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _validFrom ?? now,
      firstDate: DateTime(now.year - 1),
      lastDate: DateTime(now.year + 2),
    );
    if (picked != null) setState(() => _validFrom = picked);
  }

  Future<void> _send(bool isDe) async {
    final hours = _num(_hoursCtrl.text);
    final pay = _num(_payCtrl.text);
    if (_validFrom == null || _employmentType == null || hours == null || hours <= 0 || pay == null || pay <= 0) {
      AppSnackbar.error(context, isDe ? 'Bitte alle Felder mit * ausfüllen.' : 'Please fill in all fields marked with *.');
      return;
    }
    setState(() => _sending = true);
    final typeLabel = _employmentTypes.firstWhere((t) => t.$1 == _employmentType).$2;
    final monthly = _monthly;
    final res = await ApiService.addPayrollEmployeeEvent(
      widget.employee.id,
      type: 'PAY_CHANGE',
      date: _dateLabel(_validFrom!),
      employmentType: _employmentType,
      hoursPerWeek: _hoursCtrl.text.trim(),
      payType: _payType,
      wageAmount: _payCtrl.text.trim(),
      details: 'Pay/hours change from ${_dateLabel(_validFrom!)}: $typeLabel, ${_hoursCtrl.text.trim()} h/week, '
          '€${_payCtrl.text.trim()}${_payType == payHourly ? '/h' : '/month'}'
          '${monthly != null ? ' (approx. €${monthly.toStringAsFixed(2)}/month)' : ''}',
    );
    if (!mounted) return;
    setState(() => _sending = false);
    if (res['success'] == true) {
      AppSnackbar.success(context, isDe ? 'Änderung an die Steuerkanzlei gesendet' : 'Change sent to the tax office');
      Navigator.pop(context, res['employee'] is PayrollEmployee ? res['employee'] : true);
    } else {
      AppSnackbar.error(context, (res['error'] ?? (isDe ? 'Senden fehlgeschlagen' : 'Sending failed')).toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final monthly = _monthly;
        return Scaffold(
          backgroundColor: AppColors.background,
          appBar: AppBar(
            backgroundColor: AppColors.surface,
            foregroundColor: AppColors.textPrimary,
            elevation: 0,
            title: Text(
              isDe ? 'Gehalt oder Stunden ändern' : 'Change pay or hours',
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
          ),
          body: ListView(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
            children: [
              Text(
                widget.employee.name,
                style: const TextStyle(color: AppColors.textSecondary, fontSize: 14, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 4),
              Text(
                isDe ? 'Gehalt oder Stunden ändern' : 'Change pay or hours',
                style: const TextStyle(color: AppColors.textPrimary, fontSize: 22, fontWeight: FontWeight.w900),
              ),
              const SizedBox(height: 18),

              _label(isDe ? 'Gültig ab' : 'Valid from'),
              InkWell(
                onTap: _pickDate,
                borderRadius: BorderRadius.circular(14),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
                  decoration: _boxDecoration(),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          _validFrom == null ? (isDe ? 'TT.MM.JJJJ' : 'dd.mm.yyyy') : _dateLabel(_validFrom!),
                          style: TextStyle(
                            color: _validFrom == null ? AppColors.textTertiary : AppColors.textPrimary,
                            fontSize: 16,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      const Icon(Icons.calendar_today_rounded, size: 20, color: AppColors.textSecondary),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 20),

              _label(isDe ? 'Art der Beschäftigung' : 'Type of employment'),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: _employmentTypes
                    .map((t) => _chip(isDe ? t.$3 : t.$2, _employmentType == t.$1, () => setState(() => _employmentType = t.$1)))
                    .toList(),
              ),
              const SizedBox(height: 20),

              _label(isDe ? 'Stunden pro Woche' : 'Hours per week'),
              _input(_hoursCtrl, hint: isDe ? 'z. B. 20' : 'e.g. 20'),
              const SizedBox(height: 20),

              _label(isDe ? 'Vergütungsart' : 'Pay type'),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  _chip(isDe ? 'Stundenlohn' : 'Hourly wage', _payType == payHourly, () => setState(() => _payType = payHourly)),
                  _chip(isDe ? 'Monatsgehalt' : 'Monthly salary', _payType == payMonthly, () => setState(() => _payType = payMonthly)),
                ],
              ),
              const SizedBox(height: 20),

              _label(isDe ? 'Lohn in €' : 'Pay in €'),
              _input(_payCtrl, hint: _payType == payHourly ? (isDe ? 'pro Stunde, z. B. 13,90' : 'per hour, e.g. 13.90') : (isDe ? 'pro Monat' : 'per month')),
              const SizedBox(height: 10),
              if (monthly != null) ...[
                Text.rich(
                  TextSpan(
                    text: isDe ? 'Monatlich ca. ' : 'Monthly approx. ',
                    style: const TextStyle(color: AppColors.textSecondary, fontSize: 14),
                    children: [
                      TextSpan(
                        text: _money(monthly, isDe),
                        style: const TextStyle(color: AppColors.textPrimary, fontWeight: FontWeight.w800),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                _rangeBanner(monthly, isDe),
              ],
            ],
          ),
          bottomNavigationBar: SafeArea(
            child: Container(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
              decoration: const BoxDecoration(
                color: AppColors.surface,
                border: Border(top: BorderSide(color: AppColors.border)),
              ),
              child: Row(
                children: [
                  OutlinedButton(
                    onPressed: _sending ? null : () => Navigator.pop(context),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.textPrimary,
                      side: const BorderSide(color: AppColors.border),
                      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    child: Text(isDe ? 'Abbrechen' : 'Cancel', style: const TextStyle(fontWeight: FontWeight.w800)),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: ElevatedButton(
                      onPressed: _sending ? null : () => _send(isDe),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF34C77B),
                        foregroundColor: const Color(0xFF0B2A1C),
                        padding: const EdgeInsets.symmetric(vertical: 16),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      child: _sending
                          ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                          : Text(isDe ? 'An Steuerkanzlei senden' : 'Send to tax office', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _rangeBanner(double monthly, bool isDe) {
    final isMini = (_employmentType ?? '').startsWith('Minijob');
    late final String text;
    late final Color bg;
    late final Color fg;
    if (monthly <= miniJobLimit) {
      text = isDe ? 'Minijob-Bereich (bis 603 € im Monat)' : 'Mini-job range (up to €603 a month)';
      bg = AppColors.greenBox;
      fg = AppColors.greenIcon;
    } else if (isMini) {
      text = isDe
          ? 'Über der Minijob-Grenze von 603 € – bitte Art der Beschäftigung prüfen.'
          : 'Above the mini-job limit of €603 – please check the type of employment.';
      bg = AppColors.redBox;
      fg = AppColors.redText;
    } else if (monthly <= transitionLimit) {
      text = isDe ? 'Übergangsbereich / Midijob (603,01 – 2.000 €)' : 'Transition range / Midijob (€603.01 – €2,000)';
      bg = AppColors.yellowBox;
      fg = AppColors.yellowIcon;
    } else {
      return const SizedBox.shrink();
    }
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(12)),
      child: Text(text, style: TextStyle(color: fg, fontSize: 14, fontWeight: FontWeight.w600)),
    );
  }

  BoxDecoration _boxDecoration() => BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      );

  Widget _label(String text) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Text.rich(
          TextSpan(
            text: text,
            style: const TextStyle(color: AppColors.textPrimary, fontSize: 14, fontWeight: FontWeight.w800),
            children: const [TextSpan(text: ' *', style: TextStyle(color: AppColors.redText))],
          ),
        ),
      );

  Widget _input(TextEditingController ctrl, {String? hint}) => TextField(
        controller: ctrl,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        style: const TextStyle(color: AppColors.textPrimary, fontSize: 16, fontWeight: FontWeight.w600),
        decoration: InputDecoration(
          hintText: hint,
          filled: true,
          fillColor: AppColors.surface,
          contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.border)),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.border)),
          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.primary, width: 1.5)),
        ),
      );

  Widget _chip(String label, bool selected, VoidCallback onTap) => InkWell(
        borderRadius: BorderRadius.circular(24),
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 150),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          decoration: BoxDecoration(
            color: selected ? AppColors.primary : AppColors.surface,
            borderRadius: BorderRadius.circular(24),
            border: Border.all(color: selected ? AppColors.primary : AppColors.border),
          ),
          child: Text(
            label,
            style: TextStyle(
              color: selected ? Colors.white : AppColors.textPrimary,
              fontSize: 15,
              fontWeight: selected ? FontWeight.w800 : FontWeight.w600,
            ),
          ),
        ),
      );
}
