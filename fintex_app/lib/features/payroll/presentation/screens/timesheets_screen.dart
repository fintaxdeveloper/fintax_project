import 'package:flutter/material.dart';
import '../../../../core/l10n/translations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_snackbar.dart';
import '../../../../localization.dart';
import '../../../authentication/models/user_model.dart';

class TimesheetsScreen extends StatefulWidget {
  final UserModel user;
  const TimesheetsScreen({super.key, required this.user});

  @override
  State<TimesheetsScreen> createState() => _TimesheetsScreenState();
}

class _TimesheetsScreenState extends State<TimesheetsScreen> {
  int _selectedMonth = 1; // 0: Oct 2026, 1: Nov 2026
  int _inputMode = 1; // 0: Photo or file, 1: Type in hours

  final Map<String, TextEditingController> _hoursControllers = {
    'Emre Yılmaz': TextEditingController(),
    'Sara Ahmadi': TextEditingController(),
    'Murat Kaya': TextEditingController(),
    'Lena Weber': TextEditingController(),
  };

  @override
  void dispose() {
    for (final ctrl in _hoursControllers.values) {
      ctrl.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';

    final employees = [
      {'name': 'Emre Yılmaz', 'type': isDe ? 'Vollzeit' : 'Full-time'},
      {'name': 'Sara Ahmadi', 'type': isDe ? 'Teilzeit' : 'Part-time'},
      {'name': 'Murat Kaya', 'type': isDe ? 'Minijob bis 603 €' : 'Mini-job up to €603'},
      {'name': 'Lena Weber', 'type': '—'},
    ];

    return Scaffold(
      backgroundColor: AppColors.background,
      body: SafeArea(
        child: Column(
          children: [
            // Header
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
              child: Row(
                children: [
                  GestureDetector(
                    onTap: () => Navigator.pop(context),
                    child: Container(
                      width: 42,
                      height: 42,
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(13),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: const Icon(Icons.arrow_back_rounded, color: AppColors.textPrimary, size: 20),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      isDe ? 'Stundenzettel' : 'Timesheets',
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 20,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: ListView(
                physics: const BouncingScrollPhysics(),
                padding: const EdgeInsets.symmetric(horizontal: 16),
                children: [
                  Text(
                    isDe ? 'Stundenzettel' : 'Timesheets',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 22,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 14),
                  Text(
                    isDe ? 'Monat' : 'Month',
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      _monthTab(0, isDe ? 'Oktober 2026' : 'October 2026'),
                      const SizedBox(width: 10),
                      _monthTab(1, isDe ? 'November 2026' : 'November 2026'),
                    ],
                  ),
                  const SizedBox(height: 20),
                  Text(
                    isDe ? 'Wie möchten Sie die Stunden übermitteln?' : 'How would you like to send the hours?',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 14.5,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 10),
                  // Segmented toggle
                  Container(
                    padding: const EdgeInsets.all(4),
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: GestureDetector(
                            onTap: () => setState(() => _inputMode = 0),
                            child: Container(
                              padding: const EdgeInsets.symmetric(vertical: 12),
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: _inputMode == 0 ? const Color(0xFF1E293B) : Colors.transparent,
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Text(
                                isDe ? 'Foto oder Datei' : 'Photo or file',
                                style: TextStyle(
                                  color: _inputMode == 0 ? Colors.white : AppColors.textSecondary,
                                  fontSize: 13,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ),
                        ),
                        Expanded(
                          child: GestureDetector(
                            onTap: () => setState(() => _inputMode = 1),
                            child: Container(
                              padding: const EdgeInsets.symmetric(vertical: 12),
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: _inputMode == 1 ? const Color(0xFF1E293B) : Colors.transparent,
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Text(
                                isDe ? 'Stunden eingeben' : 'Type in hours',
                                style: TextStyle(
                                  color: _inputMode == 1 ? Colors.white : AppColors.textSecondary,
                                  fontSize: 13,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 20),
                  if (_inputMode == 0) ...[
                    Container(
                      height: 140,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          const Icon(Icons.camera_alt_outlined, color: AppColors.emeraldIcon, size: 28),
                          const SizedBox(height: 8),
                          Text(
                            isDe ? 'Stundenzettel fotografieren oder Datei wählen' : 'Photograph timesheet or choose file',
                            style: const TextStyle(
                              color: AppColors.textPrimary,
                              fontSize: 13.5,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ] else ...[
                    // Employees hours card container
                    Container(
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(22),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Column(
                        children: [
                          for (int i = 0; i < employees.length; i++) ...[
                            Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                              child: Row(
                                children: [
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          employees[i]['name']!,
                                          style: const TextStyle(
                                            color: AppColors.textPrimary,
                                            fontSize: 15,
                                            fontWeight: FontWeight.w800,
                                          ),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          employees[i]['type']!,
                                          style: const TextStyle(
                                            color: AppColors.textSecondary,
                                            fontSize: 12.5,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 12),
                                  SizedBox(
                                    width: 110,
                                    height: 44,
                                    child: TextField(
                                      controller: _hoursControllers[employees[i]['name']],
                                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                      style: const TextStyle(
                                        color: AppColors.textPrimary,
                                        fontSize: 14,
                                        fontWeight: FontWeight.w700,
                                      ),
                                      decoration: InputDecoration(
                                        hintText: isDe ? 'Stunden' : 'Hours',
                                        hintStyle: TextStyle(
                                          color: AppColors.textSecondary.withValues(alpha: 0.5),
                                          fontSize: 13,
                                          fontWeight: FontWeight.w600,
                                        ),
                                        filled: true,
                                        fillColor: AppColors.background,
                                        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                                        border: OutlineInputBorder(
                                          borderRadius: BorderRadius.circular(12),
                                          borderSide: const BorderSide(color: AppColors.border),
                                        ),
                                        enabledBorder: OutlineInputBorder(
                                          borderRadius: BorderRadius.circular(12),
                                          borderSide: const BorderSide(color: AppColors.border),
                                        ),
                                        focusedBorder: OutlineInputBorder(
                                          borderRadius: BorderRadius.circular(12),
                                          borderSide: const BorderSide(color: AppColors.primary),
                                        ),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            if (i < employees.length - 1)
                              const Divider(height: 1, color: AppColors.border),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                    // Warning box
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFF7F1D1D),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: const Color(0xFF991B1B)),
                      ),
                      child: Text(
                        isDe ? 'Bitte einen Stundenzettel hochladen oder Stunden eingeben.' : 'Please upload a timesheet or enter hours.',
                        style: const TextStyle(
                          color: Color(0xFFFCA5A5),
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
            // Bottom CTA
            Container(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
              decoration: const BoxDecoration(
                color: AppColors.background,
                border: Border(top: BorderSide(color: AppColors.borderLight)),
              ),
              child: SizedBox(
                height: 52,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.white,
                    elevation: 0,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                  ),
                  onPressed: () {
                    AppSnackbar.success(context, isDe ? 'Stundenzettel an Steuerkanzlei gesendet!' : 'Timesheet sent to tax office!');
                    Navigator.pop(context);
                  },
                  child: Text(
                    isDe ? 'An Steuerkanzlei senden' : 'Send to tax office',
                    style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
      },
    );
  }

  Widget _monthTab(int index, String label) {
    final active = _selectedMonth == index;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _selectedMonth = index),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 12),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: active ? AppColors.surface : AppColors.background,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: active ? AppColors.primary : AppColors.border,
              width: active ? 1.5 : 1,
            ),
          ),
          child: Text(
            label,
            style: TextStyle(
              color: active ? AppColors.primary : AppColors.textSecondary,
              fontSize: 13,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
      ),
    );
  }
}
