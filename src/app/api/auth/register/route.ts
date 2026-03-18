// app/api/auth/register/route.ts
import { NextRequest, NextResponse } from 'next/server';
//import bcrypt from 'bcryptjs';  You'll need to install this: npm install bcryptjs @types/bcryptjs
import mysql from 'mysql2/promise';

/* eslint-disable */
async function updateExpiredReservations(connection: any) {
  try {
    console.log('\n=== Checking for expired reservations ===');
    console.log('Current time:', new Date().toISOString());
    
    // First, let's see what we're working with
    const [occupiedRows]: any = await connection.execute(`
  
  SELECT 
      id,
      username,
      room,
      seat,
      date_out,
      period_time,
      status,
      CONCAT(date_out, ' ', SUBSTRING_INDEX(period_time, '-', -1)) as end_datetime,
      NOW() as current_datetime,
      CONCAT(date_out, ' ', SUBSTRING_INDEX(period_time, '-', -1)) < NOW() as is_expired
    FROM cosci_reservation.BookingTest
    WHERE (status = 'occupied' OR status = 'pending')
    LIMIT 5
  
`);
    
    console.log('Sample occupied reservations:', occupiedRows);
    
    // Count how many should be expired
    
    const [CountResult]: any = await connection.execute(`
      SELECT COUNT(*) as count
      FROM cosci_reservation.BookingTest
      WHERE (status = 'occupied' OR status = 'pending')
      AND CONCAT(date_out, ' ', SUBSTRING_INDEX(period_time, '-', -1), ':00') < NOW()
    `);

    console.log('Reservations to expire:', CountResult[0].count);

    
  

    const query = `
      UPDATE cosci_reservation.BookingTest
      SET status = 'complete', updated_at = NOW()
      WHERE (status = 'occupied' OR status = 'pending')
      AND CONCAT(date_out, ' ', SUBSTRING_INDEX(period_time, '-', -1), ':00') < NOW()
    `;

    const prequery = `
      UPDATE cosci_reservation.BookingTest
      SET status = 'occupied', updated_at = NOW()
      WHERE (status = 'reserved' OR status = 'pending')
      AND CONCAT(date_in, ' ', SUBSTRING_INDEX(period_time, '-', -1), ':00') > NOW()
    `;

       const [result]: any = await connection.execute(query);
    console.log('Update result - Rows affected:', result.affectedRows);
    console.log('=== Expiry check complete ===\n');

    return result.affectedRows;
  } catch (error) {
    console.error('Error in updateExpiredReservations:', error);
    return 0;
  }
}
/* eslint-disable */
async function preReservationsToOccupied(connection: any) {
  try {
    console.log('\n=== Checking for pre-reservations to activate ===');
    console.log('Current time:', new Date().toISOString());
    
    const [reservedRows]: any = await connection.execute(`
      SELECT 
        id,
        username,
        room,
        seat,
        DATE(date_in) as booking_date,
        date_in,
        date_out,
        period_time,
        status,
        CONCAT(DATE(date_in), ' ', SUBSTRING_INDEX(period_time, '-', 1), ':00') as start_datetime,
        CONCAT(DATE(date_in), ' ', SUBSTRING_INDEX(period_time, '-', -1), ':00') as end_datetime,
        NOW() as current_datetime,
        CONCAT(DATE(date_in), ' ', SUBSTRING_INDEX(period_time, '-', 1), ':00') <= NOW() as has_started,
        CONCAT(DATE(date_in), ' ', SUBSTRING_INDEX(period_time, '-', -1), ':00') >= NOW() as not_ended
      FROM cosci_reservation.BookingTest
      WHERE status = 'reserved'
      LIMIT 10
    `);
    
    console.log('📋 Sample reserved reservations:');
    reservedRows.forEach((row: any) => {
      console.log(`  ${row.room}-${row.seat}:`);
      console.log(`    Booking date: ${row.booking_date}`);
      console.log(`    Start: ${row.start_datetime} | has_started: ${row.has_started}`);
      console.log(`    End: ${row.end_datetime} | not_ended: ${row.not_ended}`);
    });
    
    // Count how many should become occupied
    const [CountResult]: any = await connection.execute(`
      SELECT COUNT(*) as count
      FROM cosci_reservation.BookingTest
      WHERE status = 'reserved'
        AND CONCAT(DATE(date_in), ' ', SUBSTRING_INDEX(period_time, '-', 1), ':00') <= NOW()
        AND CONCAT(DATE(date_in), ' ', SUBSTRING_INDEX(period_time, '-', -1), ':00') >= NOW()
    `);

    console.log('Reservations to activate (reserved → occupied):', CountResult[0].count);

    // Update reservations
    const prequery = `
      UPDATE cosci_reservation.BookingTest
      SET status = 'occupied', updated_at = NOW()
      WHERE status = 'reserved'
        AND CONCAT(DATE(date_in), ' ', SUBSTRING_INDEX(period_time, '-', 1), ':00') <= NOW()
        AND CONCAT(DATE(date_in), ' ', SUBSTRING_INDEX(period_time, '-', -1), ':00') >= NOW()
    `;

    const [result]: any = await connection.execute(prequery);
    console.log('Update result - Rows affected (reserved → occupied):', result.affectedRows);
    console.log('=== Pre-reservation activation complete ===\n');

    return result.affectedRows;
  } catch (error) {
    console.error('Error in preReservationsToOccupied:', error);
    return 0;
  }
}
/* eslint-enable */
export async function POST(req: NextRequest) {
  const pool = mysql.createPool({
      host: process.env.DB_HOST,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME3,
    });

    let connection;

  try {
    // Parse request body - match what frontend sends
    const { 
      role, 
      id,        // This is either studentId or buasri from frontend
      buasri,    // This is the buasri ID (studentbuasriId or buasri)
      password, 
      fullName, 
      email, 
      advisor   // Only for students
    } = await req.json();

    console.log('Received registration data:', { role, id, buasri, fullName, email });

    // Validation
    if (!role || !id || !buasri || !password || !fullName || !email) {
      return NextResponse.json(
        { success: false, message: 'Please fill in all required fields.' },
        { status: 400 }
      );
    }

    // Role-specific validation
    if (role === 'student' && ( !advisor)) {
      return NextResponse.json(
        { success: false, message: 'Major and advisor are required for students.' },
        { status: 400 }
      );
    }

  

    connection = await pool.getConnection();
    

    // Check if user already exists in database
if (role === 'student') {
  const [existingStudents] = await connection.query(
    'SELECT * FROM registration_member WHERE id = ? OR email = ?',
    [id, email]  // Now matches 2 placeholders
  );

  if (Array.isArray(existingStudents) && existingStudents.length > 0) {
    return NextResponse.json(
      { success: false, message: 'Student with this ID or email already exists.' },
      { status: 400 }
    );
  }
} else if (role === 'staff') {
  const [existingStaff] = await connection.query(
    'SELECT * FROM registration_member WHERE buasri = ? OR email = ?',
    [buasri, email]  // Now matches 2 placeholders
  );

  if (Array.isArray(existingStaff) && existingStaff.length > 0) {
    return NextResponse.json(
      { success: false, message: 'Staff member with this ID or email already exists.' },
      { status: 400 }
    );
  }
}
   
    // Insert new user into database
    // Adjust table name and columns to match your schema
     if (role === 'student') {
    const insertQuery = `
      INSERT INTO registration_member 
      (id,buasri,role, password, name,advisor,email, created_at) 
      VALUES (?, ?,?, ?, ?, ?, ?, NOW())
    `;

    await connection.query(insertQuery, [
         id,              // student_id (from your form: studentId)
        buasri,          // student_buasri (from your form: studentbuasriId)
        'student',
        password,  // student_password (HASHED!)
        fullName,        // student_name
        advisor,         // student_advisor
        email,           // student_email
      ]);
}else if (role === 'staff') {
      const insertQuery2 = `
        INSERT INTO registration_member 
        (id, buasri, role, password, name, advisor, email, created_at) 
        VALUES (?, ?,?,?, ?, '-', ?, NOW())
      `;

      await connection.query(insertQuery2, [
        id,              // staff_id (from frontend: staffId)
        buasri,          // staff_buasri (from frontend: buasri)
        'staff',
        password,  // staff_password (HASHED)
        fullName,        // staff_name
        email,           // staff_email
      ]);

      console.log('New user registered:', { id, role, email });
    }

     
  

    
    return NextResponse.json(
      { success: true, message: 'Registration successful! You can now login.',user: { id, role, fullName, email } },
      { status: 201 }
    );

  } catch (error) {
    console.error('Registration error:', error);
    return NextResponse.json(
      { success: false, message: 'An error occurred during registration.' },
      { status: 500 }
    );
  }finally {
    if (connection) connection.release();
  }
}