export default ({database,request})=>({status:201,body:database.collection('items').insert(request.body)});
