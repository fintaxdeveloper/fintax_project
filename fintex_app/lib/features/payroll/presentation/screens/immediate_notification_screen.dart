import 'package:flutter/material.dart';
import '../../../../core/l10n/translations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_snackbar.dart';
import '../../../../localization.dart';
import '../../../../models/todo_task.dart';
import '../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import 'employee_detail_screen.dart';

class ImmediateNotificationScreen extends StatefulWidget {
  final UserModel user;
  const ImmediateNotificationScreen({super.key, required this.user});

  @override
  State<ImmediateNotificationScreen> createState() => _ImmediateNotificationScreenState();
}

class _ImmediateNotificationScreenState extends State<ImmediateNotificationScreen> {
  final _firstNameCtrl = TextEditingController(text: 'Ali');
  final _lastNameCtrl = TextEditingController(text: 'Rahimi');
  final _workDateCtrl = TextEditingController(text: '12/01/2026');
  final _startTimeCtrl = TextEditingController(text: '09:00 AM');
  bool _hasSvNumber = true;
  final _svNumberCtrl = TextEditingController(text: '12010199R015');
  final _companyNoCtrl = TextEditingController(text: '12345678');
  bool _submitting = false;

  @override
  void dispose() {
    _firstNameCtrl.dispose();
    _lastNameCtrl.dispose();
    _workDateCtrl.dispose();
    _startTimeCtrl.dispose();
    _svNumberCtrl.dispose();
    _companyNoCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';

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
                      isDe ? 'Sofortmeldung' : 'Immediate notification',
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
                    isDe ? 'Sofortmeldung' : 'Immediate notification',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 22,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 16),
                  // Warning amber card
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: const Color(0xFF78350F),
                      borderRadius: BorderRadius.circular(18),
                      border: Border.all(color: const Color(0xFF92400E)),
                    ),
                    child: Text(
                      isDe
                          ? 'Bitte mindestens 24 Stunden vor Arbeitsbeginn senden. Es zählen nur Werktage: ab Freitag 12 Uhr gilt es als am Montag eingegangen.'
                          : 'Please send at least 24 hours before work starts. Only weekdays count: from Friday 12 noon, it counts as received on Monday.',
                      style: const TextStyle(
                        color: Color(0xFFFDE68A),
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        height: 1.35,
                      ),
                    ),
                  ),
                  const SizedBox(height: 20),
                  _buildTextField(isDe ? 'Vorname *' : 'First name *', _firstNameCtrl),
                  const SizedBox(height: 16),
                  _buildTextField(isDe ? 'Nachname *' : 'Last name *', _lastNameCtrl),
                  const SizedBox(height: 16),
                  _buildTextField(isDe ? 'Erster Arbeitstag *' : 'First working day *', _workDateCtrl, suffixIcon: Icons.calendar_today_rounded),
                  const SizedBox(height: 16),
                  _buildTextField(isDe ? 'Startzeit *' : 'Start time *', _startTimeCtrl, suffixIcon: Icons.access_time_rounded),
                  const SizedBox(height: 12),
                  // Deadline met box
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: const Color(0xFF0F2C24),
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: const Color(0xFF10B981)),
                    ),
                    child: Text(
                      isDe ? 'Frist eingehalten.' : 'Deadline met.',
                      style: const TextStyle(
                        color: Color(0xFF6EE7B7),
                        fontSize: 13,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    isDe ? 'Hat der Mitarbeiter eine Sozialversicherungsnummer? *' : 'Does the employee have a social security number? *',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      ChoiceChip(
                        label: const Text('yes'),
                        selected: _hasSvNumber,
                        onSelected: (_) => setState(() => _hasSvNumber = true),
                      ),
                      const SizedBox(width: 10),
                      ChoiceChip(
                        label: const Text('no'),
                        selected: !_hasSvNumber,
                        onSelected: (_) => setState(() => _hasSvNumber = false),
                      ),
                    ],
                  ),
                  if (_hasSvNumber) ...[
                    const SizedBox(height: 16),
                    _buildTextField(isDe ? 'Sozialversicherungsnummer *' : 'Social security number *', _svNumberCtrl),
                  ],
                  const SizedBox(height: 16),
                  _buildTextField(isDe ? 'Betriebsnummer (aus Ihren Stammdaten)' : 'Company number (from your master data)', _companyNoCtrl),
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
              child: Row(
                children: [
                  Expanded(
                    child: TextButton(
                      onPressed: () => Navigator.pop(context),
                      style: TextButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      child: Text(
                        isDe ? 'Abbrechen' : 'Cancel',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontWeight: FontWeight.w700,
                          fontSize: 15,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    flex: 2,
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF10B981),
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        elevation: 0,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      onPressed: _submitting ? null : () async {
                        final firstName = _firstNameCtrl.text.trim();
                        final lastName = _lastNameCtrl.text.trim();
                        if (firstName.isEmpty || lastName.isEmpty) {
                          AppSnackbar.warning(
                            context,
                            isDe
                                ? 'Bitte Vor- und Nachname eingeben.'
                                : 'Please enter first and last name.',
                          );
                          return;
                        }
                        setState(() => _submitting = true);
                        final res = await ApiService.createPayrollEmployee({
                          'client_id': widget.user.id,
                          'first_name': firstName,
                          'last_name': lastName,
                          'start_date': _workDateCtrl.text.trim(),
                          'has_sv_number': _hasSvNumber,
                          'sv_number': _hasSvNumber ? _svNumberCtrl.text.trim() : '',
                          'company_number': _companyNoCtrl.text.trim(),
                          'job_title': isDe ? 'Sofortmeldung' : 'Immediate start',
                          'employment_type': 'Sofortmeldung',
                        });
                        if (!mounted) return;
                        setState(() => _submitting = false);
                        if (res['success'] == true && res['employee'] is PayrollEmployee) {
                          final created = res['employee'] as PayrollEmployee;
                          AppSnackbar.success(
                            context,
                            isDe
                                ? 'Sofortmeldung erfolgreich gesendet!'
                                : 'Immediate notification sent successfully!',
                          );
                          Navigator.pushReplacement(
                            context,
                            MaterialPageRoute(
                              builder: (_) => EmployeeDetailScreen(
                                user: widget.user,
                                employee: created,
                              ),
                            ),
                          );
                        } else {
                          AppSnackbar.error(
                            context,
                            res['error']?.toString() ?? Tr.get('errSaveEmployee'),
                          );
                        }
                      },
                      child: _submitting
                          ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.3, color: Colors.white))
                          : Text(
                              isDe ? 'Sofortmeldung senden' : 'Send immediate notification',
                              style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800),
                            ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
      },
    );
  }

  Widget _buildTextField(String label, TextEditingController ctrl, {IconData? suffixIcon}) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(
            color: AppColors.textPrimary,
            fontSize: 13,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 8),
        TextField(
          controller: ctrl,
          style: const TextStyle(color: AppColors.textPrimary, fontSize: 14.5, fontWeight: FontWeight.w600),
          decoration: InputDecoration(
            filled: true,
            fillColor: AppColors.surface,
            suffixIcon: suffixIcon != null ? Icon(suffixIcon, color: AppColors.textSecondary, size: 20) : null,
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: AppColors.border)),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: AppColors.border)),
            focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: AppColors.primary)),
          ),
        ),
      ],
    );
  }
}
