import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../localization.dart';
import '../../../authentication/models/user_model.dart';
import 'new_employee_screen.dart';
import 'new_employee_upload_screen.dart';
import 'immediate_notification_screen.dart';

class NewEmployeeChoiceScreen extends StatelessWidget {
  final UserModel user;
  final bool sofortmeldungRequired;
  final String companyNumber;

  const NewEmployeeChoiceScreen({
    super.key,
    required this.user,
    this.sofortmeldungRequired = true,
    this.companyNumber = '',
  });

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';

        return Scaffold(
      backgroundColor: AppColors.background,
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Header
              Row(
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
              const SizedBox(height: 20),
              // Immediate notification (Sofortmeldung) – always available
              ...[
                GestureDetector(
                  onTap: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => ImmediateNotificationScreen(
                          user: user,
                          initialCompanyNumber: companyNumber,
                        ),
                      ),
                    );
                  },
                child: Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: const Color(0xFF3A2A0E),
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: AppColors.accentGold, width: 1.5),
                  ),
                  child: Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: AppColors.accentGold,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: const Icon(Icons.access_time_rounded, color: Colors.white, size: 26),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isDe ? 'Jemand kurzfristig starten?' : 'Someone starting at short notice?',
                              style: const TextStyle(
                                color: AppColors.accentGold,
                                fontSize: 13,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              isDe ? 'Sofortmeldung' : 'Immediate notification',
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 17,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              isDe ? 'Nur Name, Start und SV-Nummer. Alles andere später.' : 'Only name, start and social security no. Everything else later.',
                              style: const TextStyle(
                                color: Colors.white70,
                                fontSize: 12,
                                height: 1.35,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const Icon(Icons.chevron_right_rounded, color: Colors.white70, size: 20),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 24),
              ],
              Text(
                isDe ? 'Wie möchten Sie die Angaben erfassen?' : 'How would you like to enter the details?',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 18,
                  fontWeight: FontWeight.w900,
                  letterSpacing: -0.3,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                isDe ? 'Sie können jederzeit wechseln. Alles, was wir aus Dokumenten auslesen, wird Ihnen vor dem Absenden gezeigt.' : 'You can switch at any time. Anything we read from documents is shown to you before sending.',
                style: const TextStyle(
                  color: AppColors.textSecondary,
                  fontSize: 12.5,
                  height: 1.35,
                ),
              ),
              const SizedBox(height: 20),
              // Option 1: Upload documents (Recommended)
              GestureDetector(
                onTap: () {
                  Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => NewEmployeeUploadScreen(user: user)),
                  );
                },
                child: Container(
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: AppColors.surface,
                    borderRadius: BorderRadius.circular(22),
                    border: Border.all(color: AppColors.emeraldIcon, width: 1.5),
                    boxShadow: const [
                      BoxShadow(
                        color: Color(0x0C0A4B4E),
                        blurRadius: 14,
                        offset: Offset(0, 4),
                      ),
                    ],
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Container(
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: AppColors.emeraldBox,
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: const Icon(Icons.document_scanner_rounded, color: AppColors.emeraldIcon, size: 22),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                            decoration: BoxDecoration(
                              color: AppColors.emeraldBox,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              isDe ? 'Empfohlen' : 'Recommended',
                              style: const TextStyle(
                                color: AppColors.emeraldIcon,
                                fontSize: 11,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 14),
                      Text(
                        isDe ? 'Dokumente hochladen' : 'Upload documents',
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 16.5,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        isDe
                            ? 'Ausweis, Vorgesetztennachweis, Vertrag fotografieren. Wir lesen die Details; Sie ergänzen nur, was fehlt.'
                            : 'Photograph ID, previous payslip, contract. We read the details; you just add what is missing.',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 12.5,
                          height: 1.35,
                        ),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        isDe ? 'Ca. 3 Minuten' : 'About 3 minutes',
                        style: const TextStyle(
                          color: AppColors.emeraldIcon,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 14),
              // Option 2: Type it in
              GestureDetector(
                onTap: () {
                  Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => NewEmployeeScreen(user: user)),
                  );
                },
                child: Container(
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: AppColors.surface,
                    borderRadius: BorderRadius.circular(22),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: AppColors.primaryLight,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: const Icon(Icons.keyboard_rounded, color: AppColors.primary, size: 22),
                      ),
                      const SizedBox(height: 14),
                      Text(
                        isDe ? 'Manuell eingeben' : 'Type it in',
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 16.5,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        isDe ? 'Schritt für Schritt ausfüllen, ohne Dokumente.' : 'Fill in step by step, without documents.',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 12.5,
                          height: 1.35,
                        ),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        isDe ? 'Ca. 10 Minuten' : 'About 10 minutes',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 24),
              // Footer encryption notice
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: AppColors.surface,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: AppColors.border),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.lock_outline_rounded, color: AppColors.textSecondary, size: 18),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        isDe
                            ? 'Dokumente werden verschlüsselt gespeichert und nur von Ihrer Steuerkanzlei eingesehen.'
                            : 'Documents are stored encrypted and only seen by your tax office.',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 11.5,
                          height: 1.3,
                        ),
                      ),
                    ),
                  ],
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
}
