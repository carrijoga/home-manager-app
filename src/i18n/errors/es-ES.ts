import type { ErrorDictionary } from '../types';

/**
 * Diccionario de mensajes de error amigables en Español (es-ES).
 * Mapea los códigos estables del backend (NinhoApp.Shared.ErrorCode).
 */
export const esES: ErrorDictionary = {
  // Archivos adjuntos
  Attachment_NotFound: 'Archivo adjunto no encontrado.',

  // Autenticación y Seguridad
  Auth_InvalidOrExpiredRefreshToken: 'Tu sesión ha expirado. Por favor, inicia sesión nuevamente.',
  Auth_RefreshTokenIsMissing: 'Token de actualización no proporcionado.',
  Security_InvalidOrExpiredToken: 'Token de seguridad inválido o expirado.',
  Auth_CsrfValidationFailed: 'No se pudo validar el origen de la solicitud. Recarga la página e inténtalo de nuevo.',
  Auth_EmailVerificationTokenInvalid: 'El enlace de confirmación de correo no es válido, expiró o ya fue usado. Solicita un nuevo enlace.',
  Security_ResetQueryNotAccepted: 'Este enlace de restablecimiento usa un formato antiguo. Solicita una nueva recuperación de contraseña.',

  // Política de contraseña
  Password_TooShort: 'La contraseña debe tener al menos 15 caracteres.',
  Password_TooLong: 'La contraseña debe tener como máximo 128 caracteres.',
  Password_TooCommon: 'Esta contraseña es demasiado común y fácil de adivinar. Elige otra.',
  Password_ContainsPersonalInfo: 'La contraseña no puede ser igual a tu correo o nombre de usuario.',

  // Cuentas Bancarias
  BankAccount_AccountNotFound: 'Cuenta bancaria no encontrada.',
  BankAccount_CannotChangeConfigurationWithTransactions:
    'No se puede cambiar el tipo o saldo inicial de la cuenta porque ya existen transacciones vinculadas.',
  BankAccount_CannotTransferToSameAccount: 'No es posible transferir a la misma cuenta bancaria.',
  BankAccount_ColorRequired: 'El color de la cuenta bancaria es obligatorio.',
  BankAccount_ColorTooLong: 'El color de la cuenta bancaria no debe superar los 50 caracteres.',
  BankAccount_DestinationAccountNotFound: 'Cuenta bancaria de destino no encontrada.',
  BankAccount_DifferentNests: 'Ambas cuentas bancarias deben pertenecer al mismo nido.',
  BankAccount_HasLinkedTransactions:
    'Esta cuenta bancaria tiene transacciones vinculadas y no se puede eliminar.',
  BankAccount_InsufficientBalanceForTransfer:
    'Saldo insuficiente en la cuenta de origen para realizar esta transferencia.',
  BankAccount_InvalidType: 'Tipo de cuenta bancaria inválido.',
  BankAccount_NameRequired: 'El nombre de la cuenta bancaria es obligatorio.',
  BankAccount_NameTooLong: 'El nombre de la cuenta bancaria no debe superar los 100 caracteres.',
  BankAccount_SourceAccountNotFound: 'Cuenta bancaria de origen no encontrada.',
  BankAccount_TransferAmountMustBePositive: 'El monto de la transferencia debe ser mayor que cero.',

  // Categorías
  Category_CannotDeleteInUse:
    'Esta categoría no se puede eliminar porque tiene transacciones financieras vinculadas.',
  Category_CannotDeleteUsedInNestConfiguration:
    'Esta categoría no se puede eliminar porque está configurada como predeterminada de compras del nido.',
  Category_CannotDeleteWithChildren:
    'Una categoría con subcategorías no se puede eliminar. Mueva o elimine sus subcategorías primero.',
  Category_ColorInvalid: 'El color de la categoría debe ser un color hexadecimal en el formato #RRGGBB.',
  Category_ColorRequired: 'Una categoría principal debe tener un color.',
  Category_IconInvalid: 'El icono de la categoría debe ser un único emoji.',
  Category_IconRequired: 'El icono de la categoría es obligatorio.',
  Category_InvalidMove:
    'Una categoría no se puede mover bajo sí misma o bajo una de sus subcategorías.',
  Category_MaxDepthExceeded:
    'Las categorías admiten solo dos niveles: una categoría principal y sus subcategorías.',
  Category_NameAlreadyExists: 'Ya existe una categoría con este nombre en este nivel.',
  Category_NameRequired: 'El nombre de la categoría es obligatorio.',
  Category_NameTooLong: 'El nombre de la categoría no debe superar 100 caracteres.',
  Category_NotFound: 'Categoría no encontrada.',
  Category_ParentScopeMismatch: 'La categoría padre debe pertenecer al mismo nido y ámbito.',
  Category_ScopeInvalid: 'La categoría no pertenece al ámbito esperado.',

  // Archivos
  File_FileEmpty: 'El archivo enviado está vacío.',
  File_TooLarge: 'El archivo supera el tamaño máximo permitido.',
  File_InvalidType: 'Tipo de archivo no compatible.',
  File_InvalidContent: 'El contenido del archivo no es válido o no coincide con el formato esperado.',
  File_InvalidName: 'El nombre del archivo no es válido. Cámbiale el nombre e inténtalo de nuevo.',

  // Transacciones Financieras y Pagos
  FinancialTransaction_AddPaymentOnlyAllowedForExpense:
    'Los pagos solo se pueden agregar a gastos.',
  FinancialTransaction_BalanceAdjustmentDescription: 'Ajuste de saldo',
  FinancialTransaction_CannotUpdateWithPayments:
    'No se puede modificar una transacción que ya tiene pagos registrados.',
  FinancialTransaction_ExpenseCannotHaveSourceId:
    'Un gasto no puede tener cuenta o tarjeta definida directamente. Registre un pago.',
  FinancialTransaction_InvalidFinancialSource: 'Fuente financiera inválida.',
  FinancialTransaction_PaymentAmountGreaterThanZero: 'El monto del pago debe ser mayor que cero.',
  FinancialTransaction_PaymentNotFound: 'Pago no encontrado.',
  FinancialTransaction_ReceiptRequiresSourceId:
    'Un ingreso requiere seleccionar una cuenta bancaria de destino.',
  FinancialTransaction_ReceiptSourceIdImmutable:
    'La cuenta bancaria vinculada al ingreso no se puede modificar.',
  FinancialTransaction_SourceBankAccountNotFoundOrInactive:
    'La cuenta bancaria seleccionada no fue encontrada o está inactiva.',
  FinancialTransaction_SourcePaymentCardNotFoundOrInactive:
    'La tarjeta de pago seleccionada no fue encontrada o está inactiva.',
  FinancialTransaction_TransferDescription: 'Transferencia entre cuentas',
  Payment_AmountMustBePositive: 'El monto del pago debe ser mayor que cero.',
  Payment_DiscountCannotBeNegative: 'El descuento del pago no puede ser negativo.',
  Payment_ExceedsTransactionValue: 'El monto del pago supera el saldo pendiente del gasto.',
  Payment_InterestCannotBeNegative: 'El interés del pago no puede ser negativo.',
  Payment_InvalidMethod: 'Método de pago inválido.',
  Payment_PaymentNotFound: 'Pago financiero no encontrado.',
  Payment_TransactionIdRequired: 'El ID de la transacción financiera es obligatorio.',
  Transaction_AlreadyPaid: 'Esta transacción ya ha sido pagada en su totalidad.',
  Transaction_CannotDeleteTransfer:
    'Las transacciones de transferencia no se pueden eliminar directamente.',
  Transaction_CannotUpdateTransfer:
    'Las transacciones de transferencia no se pueden modificar directamente.',
  Transaction_CategoryNotAllowedForType:
    'La categoría no coincide con el tipo de transacción (categorías de gasto para gastos, categorías de ingreso para ingresos).',
  Transaction_DescriptionRequired: 'La descripción de la transacción es obligatoria.',
  Transaction_DescriptionTooLong: 'La descripción de la transacción no debe superar los 200 caracteres.',
  Transaction_DueDateOnlyForExpense: 'La fecha de vencimiento solo se puede indicar para gastos.',
  Transaction_PageMustBePositive: 'La página debe ser mayor o igual a 1.',
  Transaction_PageSizeOutOfRange: 'El tamaño de página debe estar entre 1 y 1000.',
  Transaction_TransactionNotFound: 'Transacción financiera no encontrada.',
  Transaction_ValueMustBePositive: 'El valor de la transacción debe ser mayor que cero.',

  // Tarjetas de Pago
  PaymentCard_BankAccountRequired:
    'Se requiere una cuenta bancaria asociada para este tipo de tarjeta.',
  PaymentCard_CardTypeInvalid: 'Tipo de tarjeta inválido.',
  PaymentCard_ClosingDayInvalid: 'El día de cierre debe estar entre 1 y 28.',
  PaymentCard_ColorTooLong: 'El color de la tarjeta no debe superar los 50 caracteres.',
  PaymentCard_DueDayInvalid: 'El día de vencimiento debe estar entre 1 y 28.',
  PaymentCard_DueOrClosingDayRequired:
    'Se deben indicar tanto el día de vencimiento como el de cierre para tarjetas de crédito.',
  PaymentCard_HasLinkedTransactions:
    'Esta tarjeta tiene transacciones vinculadas y no se puede eliminar.',
  PaymentCard_LimitMustBePositive: 'El límite de la tarjeta de crédito debe ser mayor que cero.',
  PaymentCard_NameRequired: 'El nombre de la tarjeta es obligatorio.',
  PaymentCard_NameTooLong: 'El nombre de la tarjeta no debe superar los 100 caracteres.',
  PaymentCard_NotACreditCard: 'Esta operación solo es válida para tarjetas de crédito.',
  PaymentCard_NotFound: 'Tarjeta de pago no encontrada.',
  PaymentCard_PreviousBalanceCannotBeNegative: 'El saldo anterior de la tarjeta no puede ser negativo.',

  // Geolocalización por IP
  IpGeolocation_AddressRequired: 'La dirección IP es obligatoria para la geolocalización.',
  IpGeolocation_ResolutionFailed: 'No fue posible determinar la ubicación para la IP proporcionada.',
  IpGeolocation_ServiceUnavailable: 'El servicio de geolocalización por IP no está disponible en este momento.',
  IpGeolocation_UnexpectedError: 'Error inesperado al consultar la geolocalización por IP.',

  // Nido y Configuración del Nido
  NestConfiguration_CategoryMustBeExpenseType:
    'La categoría predeterminada del nido debe ser de tipo Gasto.',
  NestConfiguration_DefaultCategoryRequiredWhenAutoGenerateEnabled:
    'Se requiere una categoría predeterminada cuando la generación financiera automática está activada.',
  NestConfiguration_NotFound: 'Configuración del nido no encontrada.',
  NestConfiguration_OnlyOwnerOrAdminCanUpdate:
    'Solo el propietario o un administrador puede modificar la configuración del nido.',
  NestInvite_CannotInvite: 'No tienes permiso para enviar invitaciones a este nido.',
  NestInvite_EmailNotSent: 'La invitación se guardó, pero no se pudo enviar el correo. Intenta reenviarla.',
  NestInvite_Expired: 'Esta invitación expiró. Pide una nueva a quien te invitó.',
  NestInvite_InvalidData: 'Los datos de la invitación no son válidos.',
  NestInvite_InvalidEmail: 'Introduce una dirección de correo electrónico válida (hasta 320 caracteres).',
  NestInvite_NotFoundInvite: 'Invitación inválida, expirada, ya utilizada o revocada.',
  NestInvite_NotFoundNest: 'No se encontró ninguna invitación para este nido.',
  NestInvite_NotPending: 'Esta invitación ya no está pendiente.',
  NestInvite_ReceivedNotificationMessage: '{0} te invitó a unirte al nido {1}.',
  NestInvite_ReceivedNotificationTitle: 'Invitación al nido',
  NestInvite_RecipientMismatch: 'Esta invitación se envió a otro correo electrónico. Inicia sesión con la cuenta del correo invitado para aceptarla.',
  Nest_AlreadyInvited: 'Este usuario ya tiene una invitación pendiente para este nido.',
  Nest_CannotDeleteLastNest: 'No puedes eliminar tu único nido.',
  Nest_CannotRemoveOwner: 'No se puede eliminar a un propietario del nido.',
  Nest_CannotRemoveSelf: 'No puedes eliminarte a ti mismo. Usa la opción de salir del nido.',
  Nest_InsufficientRole: 'No tienes permiso para realizar esta acción en este nido.',
  Nest_JoinAttemptsExceeded: 'Demasiados intentos de unirse a un nido. Espera unos minutos e inténtalo de nuevo.',
  Nest_InviteRequiresVerifiedEmail: 'Confirma tu correo antes de aceptar esta invitación.',
  Nest_LastOwnerCannotLeave: 'Eres el último propietario de este nido y no puedes salir. Elimina el nido si ya no quieres usarlo.',
  Nest_MemberLeftNotificationMessage: '{0} salió del nido {1}.',
  Nest_MemberLeftNotificationTitle: 'Un miembro salió del nido',
  Nest_MemberRemovedMessage: 'Has sido eliminado del nido {0}.',
  Nest_MemberRemovedTitle: 'Remoción de nido',
  Nest_NewMemberNotificationMessage: '{0} se unió al nido {1}.',
  Nest_NewMemberNotificationTitle: 'Nuevo miembro en el nido',
  Nest_NotFound: 'Nido no encontrado.',
  Nest_OnlyOwnerCanDelete: 'Solo el propietario puede eliminar el nido.',
  Nest_OnlyOwnerCanRemoveMember: 'Solo el propietario puede eliminar miembros del nido.',
  Nest_UserAlreadyMember: 'El usuario ya es miembro de este nido.',

  // Tablón de Avisos
  NoticeReaction_NotFound: 'Reacción del aviso no encontrada.',
  Notice_InvalidMessage:
    'El mensaje del aviso no puede estar vacío y debe tener como máximo 200 caracteres.',
  Notice_NotFound: 'Aviso no encontrado.',
  Notice_Unauthorized: 'Solo el autor puede editar o eliminar este aviso.',

  // Notificaciones
  Notification_NotFound: 'Notificación no encontrada.',

  // Lista de Compras
  ShoppingItem_AlreadyPurchased: 'Este artículo ya ha sido marcado como comprado.',
  ShoppingItem_DoesNotBelongToList: 'El artículo de compras no pertenece a esta lista de compras.',
  ShoppingItem_CannotBeIgnored: 'Solo los artículos pendientes se pueden descartar.',
  ShoppingItem_ImportFailed: 'Error al importar artículos de compras desde el archivo.',
  ShoppingItem_ImportLimitExceeded:
    'El archivo supera el límite de artículos o categorías permitidos por importación.',
  ShoppingItem_NotFound: 'Artículo de la lista de compras no encontrado.',
  ShoppingItem_NotIgnored: 'Este artículo no está descartado.',
  ShoppingItem_NotPurchased: 'Este artículo aún no ha sido marcado como comprado.',
  ShoppingList_CannotReopenWithPaidTransaction:
    'No se puede reabrir esta lista porque su transacción financiera generada ya tiene pagos registrados.',
  ShoppingList_GeneratedFinancialObservation: 'Generado a partir de la lista de compras',
  ShoppingList_IsFinished: 'Esta lista de compras ya ha sido finalizada.',
  ShoppingList_NotFound: 'Lista de compras no encontrada.',

  // Tareas
  Task_AssignedNotificationMessage: 'Ahora eres responsable de "{0}".',
  Task_AssignedNotificationTitle: 'Nueva tarea para ti',
  Task_AssigneeNotFound: 'El usuario no está asignado a esta tarea.',
  Task_AssigneeNotInNest: 'Uno de los responsables seleccionados no pertenece a este nido.',
  Task_CompletedNotificationMessage: 'Tarea "{0}" completada.',
  Task_CompletedNotificationTitle: 'Tarea completada',
  Task_InvalidTitle:
    'El título de la tarea no puede estar vacío y debe tener como máximo 200 caracteres.',
  Task_NotCompleted: 'La tarea aún no se ha completado.',
  Task_NotFound: 'Tarea no encontrada.',
  Task_OnlyOwnerAdminOrCreatorCanChangeAssignees:
    'Solo el propietario, un administrador o el creador de la tarea pueden cambiar los responsables.',
  Task_OnlyOwnerOrAdminCanCompleteForOthers:
    'Solo el propietario o un administrador pueden completar la tarea de otro miembro.',
  Task_PageMustBePositive: 'El número de página debe ser mayor o igual a 1.',
  Task_PageSizeMustBePositive: 'La cantidad de elementos por página debe ser mayor o igual a 1.',

  // Usuario y Perfil
  UserConfiguration_InvalidLocale: 'Idioma o formato regional inválido.',
  UserConfiguration_InvalidOnboardingTour: 'Clave del tour de bienvenida inválida.',
  UserConfiguration_InvalidTheme: 'Tema de interfaz inválido.',
  User_AccountLocked:
    'Demasiados intentos de acceso fallidos. Tu cuenta está bloqueada temporalmente, por favor intenta más tarde.',
  User_AlreadyExists: 'Ya existe una cuenta registrada con este correo electrónico.',
  User_AlreadyInNest: 'Ya formas parte de este nido.',
  User_CantGenerateUsername:
    'No fue posible generar una sugerencia de nombre de usuario en este momento. Inténtalo más tarde.',
  User_CredentialsInvalid:
    'Correo o contraseña incorrectos. Varios intentos fallidos bloquean el acceso temporalmente — espera unos minutos e inténtalo de nuevo.',
  User_EmailVerificationRequired:
    'Confirma tu correo electrónico antes de crear, unirte o invitar personas a un nido.',
  User_Google_AuthenticationFailed: 'Error en la autenticación con Google.',
  User_Google_ClaimIsMissing:
    'No fue posible obtener toda la información requerida de tu cuenta de Google.',
  User_Google_EmailNotVerified: 'Google no confirmó tu correo. Usa una cuenta de Google con el correo verificado.',
  User_Google_AccountLinkRequiresVerification:
    'Ya existe una cuenta con este correo que aún no fue confirmada. Inicia sesión con la contraseña (o restablécela por correo) y confirma el correo antes de usar Google.',
  User_Google_RateLimited: 'Demasiados intentos de inicio de sesión con Google. Espera un momento e inténtalo de nuevo.',
  User_Google_SubjectMismatch: 'Esta cuenta ya está vinculada a otra cuenta de Google.',
  User_InvalidAvatarSlug: 'El avatar seleccionado no es una opción válida.',
  User_InvalidCredentials: 'Las credenciales proporcionadas son inválidas.',
  User_InvalidInformations: 'La información de registro proporcionada es inválida.',
  User_InvalidProfilePictureKey: 'La foto de perfil proporcionada es inválida.',
  User_NotFound: 'Usuario no encontrado.',
  User_NotInNest: 'No tienes acceso a este nido.',
  User_RegistrationFailed: 'No fue posible completar el registro. Inténtalo más tarde.',
  User_UserConfigurationNotFound: 'Configuración de usuario no encontrada.',
  User_UserNestNotFound: 'No se encontraron nidos para este usuario.',
  User_UserNotificationNotFound: 'Notificaciones de usuario no encontradas.',
  User_UsernameError: 'El nombre y apellido no son válidos para generar un nombre de usuario.',
  User_UsernameExists: 'Ya existe un usuario con este nombre y apellido.',

  // Clima y Meteorología
  Weather_CityNotFound: 'Ciudad no encontrada para el pronóstico del tiempo.',
  Weather_CityRequired: 'La ciudad es obligatoria para consultar el clima.',
  Weather_CoordinatesRequired:
    'Latitud y longitud son requeridas cuando la ubicación por GPS está activada.',
  Weather_DataRetrievalFailed:
    'No fue posible obtener los datos meteorológicos en este momento. Inténtalo más tarde.',
  Weather_InvalidSource: "Fuente meteorológica inválida. Se esperaba 'manual', 'gps' o 'ip'.",
  Weather_IpAddressUnavailable: 'No se pudo determinar la dirección IP para la consulta del clima.',
  Weather_ServiceMisconfigured: 'El servicio meteorológico no está configurado adecuadamente.',
  Weather_ServiceUnavailable: 'El servicio meteorológico no está disponible temporalmente.',
  Weather_UnexpectedError: 'Ocurrió un error inesperado al consultar el pronóstico del tiempo.',

  // Versiones y changelog
  Version_AlreadyExists: 'Ya existe una versión con este número.',
  Version_ChangelogDescriptionTooLong: 'La descripción del changelog debe tener como máximo 1000 caracteres.',
  Version_ChangelogTitleRequired: 'El título del changelog es obligatorio.',
  Version_ChangelogTitleTooLong: 'El título del changelog debe tener como máximo 200 caracteres.',
  Version_ChangelogTypeRequired: 'El tipo del changelog es obligatorio.',
  Version_EnvironmentRequired: 'El entorno es obligatorio.',
  Version_EnvironmentTooLong: 'El entorno debe tener como máximo 50 caracteres.',
  Version_InvalidFormat: 'La versión debe seguir el versionado semántico (p. ej.: 1.0.0, 1.0.0-alpha, 1.0.0+build).',
  Version_ReleaseDateCannotBeFuture: 'La fecha de lanzamiento no puede estar en el futuro.',
  Version_ReleaseDateRequired: 'La fecha de lanzamiento es obligatoria.',
  Version_VersionRequired: 'El número de versión es obligatorio.',
  Version_VersionTooLong: 'La versión debe tener como máximo 50 caracteres.',
};
