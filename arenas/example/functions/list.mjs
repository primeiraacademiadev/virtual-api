export default ({database})=>({status:200,body:database.collection('items').find()});
