import 'package:flutter/material.dart';
import '../../../../core/l10n/translations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_snackbar.dart';
import '../../../../localization.dart';
import '../../../authentication/models/user_model.dart';
import 'new_employee_screen.dart';

class NewEmployeeUploadScreen extends StatefulWidget {
  final UserModel user;
  const NewEmployeeUploadScreen({super.key, required this.user});

  @override
  State<NewEmployeeUploadScreen> createState() => _NewEmployeeUploadScreenState();
}

class _NewEmployeeUploadScreenState extends State<NewEmployeeUploadScreen> {
  final Set<int> _checkedDocs = {};

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';

    final docItems = [
      {
        'title': isDe ? 'Lohnsteuerbescheinigung / Gehaltsabrechnung Vorempfänger' : 'Payslip from previous employer',
        'subtitle': isDe ? 'Liefert Sozialversicherungsnr., Steuer-ID, Krankenkasse, Konfession, Kinder' : 'Provides most things: social security no., tax ID, health insurer, religion, children',
      },
      {
        'title': isDe ? 'Personalausweis oder Reisepass' : 'ID card or passport',
        'subtitle': isDe ? 'Name, Geburtsdatum, Geburtsort, Staatsangehörigkeit, Adresse' : 'Name, date of birth, place of birth, nationality, address',
      },
      {
        'title': isDe ? 'Bankkarte oder Kontoauszug' : 'Bank card or statement',
        'subtitle': isDe ? 'IBAN und Kontoinhaber' : 'IBAN and account holder',
      },
      {
        'title': isDe ? 'Arbeitsvertrag' : 'Employment contract',
        'subtitle': isDe ? 'Beginn, Tätigkeit, Stunden, Gehalt, Urlaub' : 'Start, job, hours, pay, leave',
      },
      {
        'title': isDe ? 'Sozialversicherungsausweis' : 'Social security card',
        'subtitle': isDe ? 'Nur erforderlich ohne vorherige Gehaltsabrechnung' : 'Only needed without a previous payslip',
      },
      {
        'title': isDe ? 'Aufenthaltserlaubnis' : 'Residence permit',
        'subtitle': isDe ? 'Nur für Nicht-EU-Staatsangehörige' : 'Only for non-EU nationals',
      },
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
                      isDe ? 'Neuer Mitarbeiter' : 'New employee',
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
                    isDe ? 'Dokumente hochladen' : 'Upload documents',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 22,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    isDe
                        ? 'Tippen Sie auf ein Dokument, um ein Foto aufzunehmen oder eine Datei auszuwählen. Keines davon ist obligatorisch.'
                        : 'Tap a document to take a photo or choose a file. None of them is mandatory.',
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 12.5,
                      height: 1.35,
                    ),
                  ),
                  const SizedBox(height: 18),
                  for (int i = 0; i < docItems.length; i++) ...[
                    Container(
                      margin: const EdgeInsets.only(bottom: 12),
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(18),
                        border: Border.all(color: _checkedDocs.contains(i) ? AppColors.emeraldIcon : AppColors.border),
                      ),
                      child: Row(
                        children: [
                          GestureDetector(
                            onTap: () {
                              setState(() {
                                if (_checkedDocs.contains(i)) {
                                  _checkedDocs.remove(i);
                                } else {
                                  _checkedDocs.add(i);
                                }
                              });
                            },
                            child: Container(
                              width: 24,
                              height: 24,
                              decoration: BoxDecoration(
                                color: _checkedDocs.contains(i) ? AppColors.emeraldIcon : Colors.transparent,
                                borderRadius: BorderRadius.circular(6),
                                border: Border.all(
                                  color: _checkedDocs.contains(i) ? AppColors.emeraldIcon : AppColors.borderStrong,
                                  width: 2,
                                ),
                              ),
                              child: _checkedDocs.contains(i)
                                  ? const Icon(Icons.check_rounded, color: Colors.white, size: 16)
                                  : null,
                            ),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  docItems[i]['title']!,
                                  style: const TextStyle(
                                    color: AppColors.textPrimary,
                                    fontSize: 14.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  docItems[i]['subtitle']!,
                                  style: const TextStyle(
                                    color: AppColors.textSecondary,
                                    fontSize: 12,
                                    height: 1.35,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 10),
                          IconButton(
                            onPressed: () {
                              setState(() => _checkedDocs.add(i));
                              AppSnackbar.success(context, isDe ? 'Dokument hinzugefügt!' : 'Document attached!');
                            },
                            icon: const Icon(Icons.camera_alt_outlined, color: AppColors.textSecondary),
                          ),
                        ],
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
                    Navigator.pushReplacement(
                      context,
                      MaterialPageRoute(builder: (_) => NewEmployeeScreen(user: widget.user)),
                    );
                  },
                  child: Text(
                    isDe ? 'Details auslesen' : 'Read the details',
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
}
